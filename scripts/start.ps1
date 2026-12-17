param(
    [ValidateSet('prod', 'dev')]
    [string]$Mode = 'prod',
    [int]$ApiPort = 0,
    [int]$WebPort = 0,
    [switch]$Rebuild,
    [switch]$NoBrowser,
    [switch]$SkipMigrate
)

$ErrorActionPreference = 'Continue'
Set-StrictMode -Version Latest

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$ApiDir = Join-Path $ProjectRoot "api"
$WebDir = Join-Path $ProjectRoot "web"
$RuntimeDir = Join-Path $ProjectRoot "local\runtime"
$StatePath = Join-Path $RuntimeDir "pids.json"
$BuildStampPath = Join-Path $RuntimeDir "web-build.json"

. (Join-Path $ScriptDir "common.ps1")

if (-not (Test-Path -LiteralPath $RuntimeDir)) {
    New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null
}

$startedApiPid = 0
$startedWebPid = 0

try {
    $envPath = Join-Path $ProjectRoot ".env"
    $envMap = Read-DotEnvFile -Path $envPath
    foreach ($entry in $envMap.GetEnumerator()) {
        if ([string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($entry.Key))) {
            [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
        }
    }

    $preferredApiPort = if ($ApiPort -gt 0) { $ApiPort } else { Get-ConfigInt -EnvMap $envMap -Key "API_PORT" -DefaultValue 8000 }
    $preferredWebPort = if ($WebPort -gt 0) { $WebPort } else { Get-ConfigInt -EnvMap $envMap -Key "WEB_PORT" -DefaultValue 3000 }
    $pgPort = Get-ConfigInt -EnvMap $envMap -Key "POSTGRES_PORT" -DefaultValue 5432

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor DarkGray
    Write-Host "  Finance Dashboard 一键启动 (模式: $Mode)" -ForegroundColor White
    Write-Host "============================================================" -ForegroundColor DarkGray

    # ---- 1. 清理旧项目残留进程并解析可用端口 ----
    Write-Step "检查并清理残留旧进程与端口状态..."
    $prevState = Read-RuntimeState -StatePath $StatePath
    $knownTrackedPids = New-Object System.Collections.Generic.List[int]
    $cleanedPids = New-Object System.Collections.Generic.List[int]

    if ($null -ne $prevState) {
        foreach ($propName in @('web_pid', 'api_pid')) {
            $prop = $prevState.PSObject.Properties[$propName]
            if ($null -ne $prop -and $null -ne $prop.Value) {
                $oldPid = [int]$prop.Value
                if ($oldPid -gt 4) {
                    $knownTrackedPids.Add($oldPid)
                    $role = if ($propName -eq 'web_pid') { 'web' } else { 'api' }
                    $chk = Test-IsProjectProcess -ProcessId $oldPid -ProjectRoot $ProjectRoot -Role $role -KnownTrackedPids @($oldPid)
                    if ($chk.IsProject) {
                        if (Stop-ProcessTreeSafe -ProcessId $chk.RootPid -Label "历史 $($role.ToUpper())") {
                            $cleanedPids.Add($chk.RootPid) | Out-Null
                        }
                    }
                }
            }
        }
        Remove-RuntimeState -StatePath $StatePath
    }

    # 额外扫一遍默认端口范围中已脱离 pids.json 的本项目残留进程，避免占用默认端口
    foreach ($scanPort in ($preferredApiPort..($preferredApiPort + 5))) {
        foreach ($p in (Get-ListeningPidsOnPort -Port $scanPort)) {
            $chk = Test-IsProjectProcess -ProcessId $p -ProjectRoot $ProjectRoot -Role 'api' -KnownTrackedPids $knownTrackedPids.ToArray()
            if ($chk.IsProject -and -not $cleanedPids.Contains($chk.RootPid)) {
                if (Stop-ProcessTreeSafe -ProcessId $chk.RootPid -Label "API 残留") {
                    $cleanedPids.Add($chk.RootPid) | Out-Null
                }
                Wait-PortFree -Port $scanPort -TimeoutSec 5 | Out-Null
            }
        }
    }
    foreach ($scanPort in ($preferredWebPort..($preferredWebPort + 5))) {
        foreach ($p in (Get-ListeningPidsOnPort -Port $scanPort)) {
            $chk = Test-IsProjectProcess -ProcessId $p -ProjectRoot $ProjectRoot -Role 'web' -KnownTrackedPids $knownTrackedPids.ToArray()
            if ($chk.IsProject -and -not $cleanedPids.Contains($chk.RootPid)) {
                if (Stop-ProcessTreeSafe -ProcessId $chk.RootPid -Label "WEB 残留") {
                    $cleanedPids.Add($chk.RootPid) | Out-Null
                }
                Wait-PortFree -Port $scanPort -TimeoutSec 5 | Out-Null
            }
        }
    }

    $cleanedDummy = @()
    $actualApiPort = Resolve-PortForService `
        -PreferredPort $preferredApiPort `
        -ProjectRoot $ProjectRoot `
        -Role 'api' `
        -KnownTrackedPids $knownTrackedPids.ToArray() `
        -ExcludePorts @() `
        -CleanedPidsOut ([ref]$cleanedDummy)

    $actualWebPort = Resolve-PortForService `
        -PreferredPort $preferredWebPort `
        -ProjectRoot $ProjectRoot `
        -Role 'web' `
        -KnownTrackedPids $knownTrackedPids.ToArray() `
        -ExcludePorts @($actualApiPort) `
        -CleanedPidsOut ([ref]$cleanedDummy)

    Write-Ok "端口分配完成：Web=$actualWebPort，API=$actualApiPort"

    # ---- 2. 检查 Docker 与 PostgreSQL ----
    Write-Step "检查 Docker 与 PostgreSQL 数据库容器..."
    $dockerCmd = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($null -eq $dockerCmd) {
        $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    }
    if ($null -eq $dockerCmd) {
        throw "未找到 docker 命令，请先安装并启动 Docker Desktop。"
    }

    & $dockerCmd.Source info *> $null
    if ($LASTEXITCODE -ne 0) {
        $desktopExe = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
        if (Test-Path -LiteralPath $desktopExe) {
            Write-WarnLine "Docker Engine 未运行，正在尝试启动 Docker Desktop（最多等待 45 秒）..."
            Start-Process -FilePath $desktopExe | Out-Null
            $dockerDeadline = (Get-Date).AddSeconds(45)
            $dockerReady = $false
            while ((Get-Date) -lt $dockerDeadline) {
                Start-Sleep -Seconds 2
                & $dockerCmd.Source info *> $null
                if ($LASTEXITCODE -eq 0) {
                    $dockerReady = $true
                    break
                }
            }
            if (-not $dockerReady) {
                throw "Docker Desktop 启动超时，请手工确认 Docker Desktop 就绪后重试。"
            }
        }
        else {
            throw "Docker Engine 未运行，请先启动 Docker Desktop。"
        }
    }

    $pgHealth = (& $dockerCmd.Source inspect -f "{{.State.Health.Status}}" finance-dashboard-pg 2>$null)
    if ($LASTEXITCODE -ne 0 -or ([string]$pgHealth).Trim() -ne "healthy") {
        $pgListeners = @(Get-ListeningPidsOnPort -Port $pgPort)
        if ($pgListeners.Count -gt 0) {
            $nonDockerOccupants = New-Object System.Collections.Generic.List[string]
            foreach ($pgPid in $pgListeners) {
                $info = Get-ProcessNodeInfo -ProcessId $pgPid
                $nameLower = if ($info) { $info.Name.ToLowerInvariant() } else { "" }
                if (-not ($nameLower -like "*docker*" -or $nameLower -like "*wsl*" -or $nameLower -like "*vpnkit*")) {
                    $nonDockerOccupants.Add("PID=$pgPid ($($info.Name))")
                }
            }
            if ($nonDockerOccupants.Count -gt 0) {
                throw "PostgreSQL 端口 $pgPort 已被非 Docker 进程占用：$($nonDockerOccupants -join ', ')。请释放该端口或调整 .env 中的 POSTGRES_PORT。"
            }
        }

        Write-Step "启动 PostgreSQL 容器 (docker compose up -d)..."
        Push-Location $ProjectRoot
        try {
            & $dockerCmd.Source compose up -d
            if ($LASTEXITCODE -ne 0) {
                throw "docker compose up -d 执行失败。"
            }
        }
        finally {
            Pop-Location
        }

        $pgDeadline = (Get-Date).AddSeconds(45)
        $pgReady = $false
        while ((Get-Date) -lt $pgDeadline) {
            $statusOut = (& $dockerCmd.Source inspect -f "{{.State.Health.Status}}" finance-dashboard-pg 2>$null)
            if ($LASTEXITCODE -eq 0 -and ([string]$statusOut).Trim() -eq "healthy") {
                $pgReady = $true
                break
            }
            Start-Sleep -Seconds 1
        }
        if (-not $pgReady) {
            throw "PostgreSQL 容器未在 45 秒内进入 healthy 状态，请执行 docker logs finance-dashboard-pg 排查。"
        }
    }
    Write-Ok "PostgreSQL (finance-dashboard-pg) 已就绪 (Port=$pgPort)"

    # ---- 3. 校验后端 Python 运行时、执行 Alembic 迁移并启动 FastAPI ----
    $apiRuntime = Resolve-ApiPython -ApiDir $ApiDir
    [Environment]::SetEnvironmentVariable("PYTHONPATH", $apiRuntime.PythonPath, 'Process')
    [Environment]::SetEnvironmentVariable("API_PORT", [string]$actualApiPort, 'Process')
    if (-not $envMap.ContainsKey("DATABASE_URL") -and [string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable("DATABASE_URL"))) {
        [Environment]::SetEnvironmentVariable("DATABASE_URL", "postgresql+psycopg://finance:change_me@localhost:$pgPort/finance_dashboard", 'Process')
    }

    if (-not $SkipMigrate) {
        Write-Step "校验数据库 Alembic 迁移状态..."
        Push-Location $ApiDir
        try {
            & $apiRuntime.PythonExe -m alembic upgrade head
            if ($LASTEXITCODE -ne 0) {
                throw "alembic upgrade head 执行失败。"
            }
        }
        finally {
            Pop-Location
        }
        Write-Ok "数据库表结构已是最新版本"
    }

    $apiOutLog = Join-Path $RuntimeDir "api.out.log"
    $apiErrLog = Join-Path $RuntimeDir "api.err.log"
    "" | Out-File -FilePath $apiOutLog -Encoding utf8
    "" | Out-File -FilePath $apiErrLog -Encoding utf8

    $uvicornArgs = @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", [string]$actualApiPort)
    if ($Mode -eq 'dev') {
        $uvicornArgs += "--reload"
    }

    Write-Step "启动 FastAPI 后端服务 (http://127.0.0.1:$actualApiPort)..."
    $apiProc = Start-Process -FilePath $apiRuntime.PythonExe `
        -ArgumentList $uvicornArgs `
        -WorkingDirectory $ApiDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $apiOutLog `
        -RedirectStandardError $apiErrLog `
        -PassThru
    $startedApiPid = [int]$apiProc.Id

    $apiHealthUrl = "http://127.0.0.1:$actualApiPort/api/v1/health"
    $apiDeadline = (Get-Date).AddSeconds(25)
    $apiReady = $false
    while ((Get-Date) -lt $apiDeadline) {
        if ($apiProc.HasExited) {
            $errTail = Get-LogTailText -LogPath $apiErrLog -Lines 30
            throw "FastAPI 进程意外退出 (ExitCode=$($apiProc.ExitCode))。`n$errTail"
        }
        if (Test-LocalHttpOk -Url $apiHealthUrl -TimeoutMs 1500) {
            $apiReady = $true
            break
        }
        Start-Sleep -Milliseconds 350
    }
    if (-not $apiReady) {
        $errTail = Get-LogTailText -LogPath $apiErrLog -Lines 30
        throw "FastAPI 健康检查超时 ($apiHealthUrl)。`n$errTail"
    }
    Write-Ok "FastAPI 后端已就绪 (PID=$startedApiPid, Port=$actualApiPort)"

    # ---- 4. 按需构建并启动 Next.js 前端 ----
    $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($null -eq $nodeCmd) {
        $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    }
    if ($null -eq $nodeCmd) {
        throw "未找到 node 命令，请确认已安装 Node.js 20+。"
    }
    $nextBin = Join-Path $WebDir "node_modules\next\dist\bin\next"
    if (-not (Test-Path -LiteralPath $nextBin)) {
        throw "未找到 $nextBin，请先在 web/ 目录执行：pnpm install"
    }

    $apiInternalUrl = "http://127.0.0.1:$actualApiPort"
    [Environment]::SetEnvironmentVariable("API_INTERNAL_URL", $apiInternalUrl, 'Process')
    [Environment]::SetEnvironmentVariable("NEXT_PUBLIC_API_BASE_URL", $apiInternalUrl, 'Process')
    [Environment]::SetEnvironmentVariable("PORT", [string]$actualWebPort, 'Process')

    if ($Mode -eq 'prod') {
        $prodValid = Test-NextProdBuildValid -WebDir $WebDir
        $sourceStamp = Get-WebSourceVersionStamp -WebDir $WebDir
        $prevBuild = Read-RuntimeState -StatePath $BuildStampPath

        $prevApiUrl = ""
        $prevStamp = ""
        $prevMode = ""
        if ($null -ne $prevBuild) {
            $propApiUrl = $prevBuild.PSObject.Properties['api_internal_url']
            if ($null -ne $propApiUrl -and $null -ne $propApiUrl.Value) {
                $prevApiUrl = [string]$propApiUrl.Value
            }
            $propStamp = $prevBuild.PSObject.Properties['source_stamp']
            if ($null -ne $propStamp -and $null -ne $propStamp.Value) {
                $prevStamp = [string]$propStamp.Value
            }
            $propMode = $prevBuild.PSObject.Properties['build_mode']
            if ($null -ne $propMode -and $null -ne $propMode.Value) {
                $prevMode = [string]$propMode.Value
            }
        }

        $needBuild = $false
        $buildReason = ""
        if ($Rebuild.IsPresent) {
            $needBuild = $true
            $buildReason = "指定了 -Rebuild 参数"
        }
        elseif (-not $prodValid.IsValid) {
            $needBuild = $true
            $buildReason = $prodValid.Reason
        }
        elseif ($null -eq $prevBuild) {
            $needBuild = $true
            $buildReason = "缺少历史生产构建记录"
        }
        elseif ($prevMode -and $prevMode -ne 'prod') {
            $needBuild = $true
            $buildReason = "上次运行为非 prod 模式"
        }
        elseif ($prevApiUrl -ne $apiInternalUrl) {
            $needBuild = $true
            $buildReason = "API_INTERNAL_URL 已变更"
        }
        elseif ($prevStamp -ne $sourceStamp) {
            $needBuild = $true
            $buildReason = "前端源码或静态资源已变更"
        }

        if ($needBuild) {
            Write-Step "检测到前端需编译生产包（原因：$buildReason），准备清理并构建 (next build, API_INTERNAL_URL=$apiInternalUrl)..."
            Remove-RuntimeState -StatePath $BuildStampPath
            $nextDir = Join-Path $WebDir ".next"
            if (Test-Path -LiteralPath $nextDir) {
                Write-Step "清理残留或陈旧的 .next 构建目录..."
                Remove-Item -LiteralPath $nextDir -Recurse -Force -ErrorAction Stop
            }
            Push-Location $WebDir
            try {
                & $nodeCmd.Source $nextBin build --no-lint
                if ($LASTEXITCODE -ne 0) {
                    throw "Next.js 生产构建失败。"
                }
            }
            finally {
                Pop-Location
            }
            $postValid = Test-NextProdBuildValid -WebDir $WebDir
            if (-not $postValid.IsValid) {
                throw "Next.js 生产构建产物校验未通过：$($postValid.Reason)"
            }
            Write-RuntimeState -StatePath $BuildStampPath -State @{
                build_mode       = "prod"
                built_at         = (Get-Date).ToString("o")
                api_internal_url = $apiInternalUrl
                source_stamp     = $sourceStamp
            }
            Write-Ok "Next.js 生产包构建完成"
        }
        else {
            Write-Ok "Next.js 生产包已是最新，跳过重复编译"
        }
    }
    else {
        # dev 模式启动前主动使 prod 构建缓存失效，避免与后续 prod 启动共用残留 .next/ 引发误判
        Remove-RuntimeState -StatePath $BuildStampPath
    }

    $webOutLog = Join-Path $RuntimeDir "web.out.log"
    $webErrLog = Join-Path $RuntimeDir "web.err.log"
    "" | Out-File -FilePath $webOutLog -Encoding utf8
    "" | Out-File -FilePath $webErrLog -Encoding utf8

    $nextArgs = if ($Mode -eq 'dev') {
        @($nextBin, "dev", "--turbopack", "-p", [string]$actualWebPort, "-H", "127.0.0.1")
    }
    else {
        @($nextBin, "start", "-p", [string]$actualWebPort, "-H", "127.0.0.1")
    }

    Write-Step "启动 Next.js 前端服务 (http://localhost:$actualWebPort)..."
    $webProc = Start-Process -FilePath $nodeCmd.Source `
        -ArgumentList $nextArgs `
        -WorkingDirectory $WebDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $webOutLog `
        -RedirectStandardError $webErrLog `
        -PassThru
    $startedWebPid = [int]$webProc.Id

    $webUrl = "http://127.0.0.1:$actualWebPort/watchlist"
    $webProxyHealthUrl = "http://127.0.0.1:$actualWebPort/api/v1/health"
    $webDeadline = (Get-Date).AddSeconds(35)
    $webReady = $false
    while ((Get-Date) -lt $webDeadline) {
        if ($webProc.HasExited) {
            $errTail = Get-LogTailText -LogPath $webErrLog -Lines 30
            throw "Next.js 进程意外退出 (ExitCode=$($webProc.ExitCode))。`n$errTail"
        }
        if ((Test-LocalHttpOk -Url $webUrl -TimeoutMs 2500) -and (Test-LocalHttpOk -Url $webProxyHealthUrl -TimeoutMs 2000)) {
            $webReady = $true
            break
        }
        Start-Sleep -Milliseconds 400
    }
    if (-not $webReady) {
        $errTail = Get-LogTailText -LogPath $webErrLog -Lines 30
        throw "Next.js 服务或 /api/v1 代理探测超时 ($webUrl)。`n$errTail"
    }
    Write-Ok "Next.js 前端与代理已就绪 (PID=$startedWebPid, Port=$actualWebPort)"

    # ---- 5. 写入运行态 PID 文件并打开浏览器 ----
    Write-RuntimeState -StatePath $StatePath -State @{
        mode             = $Mode
        started_at       = (Get-Date).ToString("o")
        api_pid          = $startedApiPid
        api_port         = $actualApiPort
        web_pid          = $startedWebPid
        web_port         = $actualWebPort
        pg_port          = $pgPort
        api_internal_url = $apiInternalUrl
    }

    $launchUrl = "http://localhost:$actualWebPort/watchlist"
    Write-Host ""
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Ok "Finance Dashboard 已成功启动！"
    Write-Host "  前端访问 : $launchUrl" -ForegroundColor White
    Write-Host "  数据中心 : http://localhost:$actualWebPort/data-ops" -ForegroundColor White
    Write-Host "  后端 API : http://127.0.0.1:$actualApiPort/docs" -ForegroundColor Gray
    Write-Host "  运行日志 : $RuntimeDir" -ForegroundColor Gray
    Write-Host "  停止命令 : 双击 stop.bat 或运行 scripts\stop.ps1" -ForegroundColor Gray
    Write-Host "------------------------------------------------------------" -ForegroundColor DarkGray

    if (-not $NoBrowser) {
        Start-Process $launchUrl | Out-Null
    }
    exit 0
}
catch {
    Write-ErrLine $_.Exception.Message
    if ($startedWebPid -gt 0) {
        Stop-ProcessTreeSafe -ProcessId $startedWebPid -Label "新建 WEB" | Out-Null
    }
    if ($startedApiPid -gt 0) {
        Stop-ProcessTreeSafe -ProcessId $startedApiPid -Label "新建 API" | Out-Null
    }
    Remove-RuntimeState -StatePath $StatePath
    exit 1
}
