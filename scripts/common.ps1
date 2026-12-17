Set-StrictMode -Version Latest

function Write-Step {
    param([string]$Message)
    Write-Host "[*] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-WarnLine {
    param([string]$Message)
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Write-ErrLine {
    param([string]$Message)
    Write-Host "[ERR] $Message" -ForegroundColor Red
}

function Read-DotEnvFile {
    param([string]$Path)

    $vars = @{}
    if (-not (Test-Path -LiteralPath $Path)) {
        return $vars
    }

    foreach ($rawLine in (Get-Content -LiteralPath $Path -Encoding UTF8)) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith('#')) {
            continue
        }
        $eqIdx = $line.IndexOf('=')
        if ($eqIdx -le 0) {
            continue
        }
        $key = $line.Substring(0, $eqIdx).Trim()
        $val = $line.Substring($eqIdx + 1).Trim()
        if ($val.Length -ge 2) {
            if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        if ($key) {
            $vars[$key] = $val
        }
    }
    return $vars
}

function Get-ConfigInt {
    param(
        [hashtable]$EnvMap,
        [string]$Key,
        [int]$DefaultValue
    )

    $raw = [Environment]::GetEnvironmentVariable($Key)
    if ([string]::IsNullOrWhiteSpace($raw) -and $EnvMap.ContainsKey($Key)) {
        $raw = $EnvMap[$Key]
    }
    $parsed = 0
    if (-not [string]::IsNullOrWhiteSpace($raw) -and [int]::TryParse($raw.Trim(), [ref]$parsed) -and $parsed -gt 0) {
        return $parsed
    }
    return $DefaultValue
}

function Get-ListeningPidsOnPort {
    param([int]$Port)

    $pids = New-Object System.Collections.Generic.List[int]
    try {
        $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        if ($conns) {
            foreach ($c in $conns) {
                $owning = [int]$c.OwningProcess
                if ($owning -gt 4 -and -not $pids.Contains($owning)) {
                    $pids.Add($owning)
                }
            }
        }
    }
    catch {
        # Fallback to netstat below
    }

    if ($pids.Count -eq 0) {
        $netstatOut = & netstat -ano -p TCP 2>$null
        if ($netstatOut) {
            $pattern = "^\s*TCP\s+\S+:$Port\s+\S+\s+LISTENING\s+(\d+)\s*$"
            foreach ($line in $netstatOut) {
                if ($line -match $pattern) {
                    $owning = [int]$Matches[1]
                    if ($owning -gt 4 -and -not $pids.Contains($owning)) {
                        $pids.Add($owning)
                    }
                }
            }
        }
    }
    return @($pids.ToArray())
}

function Get-ProcessNodeInfo {
    param([int]$ProcessId)

    try {
        $proc = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
        if ($null -eq $proc) {
            return $null
        }
        return [pscustomobject]@{
            ProcessId       = [int]$proc.ProcessId
            ParentProcessId = [int]$proc.ParentProcessId
            Name            = [string]$proc.Name
            CommandLine     = if ($null -ne $proc.CommandLine) { [string]$proc.CommandLine } else { "" }
        }
    }
    catch {
        $sysProc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
        if ($null -eq $sysProc) {
            return $null
        }
        return [pscustomobject]@{
            ProcessId       = [int]$sysProc.Id
            ParentProcessId = 0
            Name            = [string]$sysProc.ProcessName
            CommandLine     = ""
        }
    }
}

function Test-IsProjectProcess {
    param(
        [int]$ProcessId,
        [string]$ProjectRoot,
        [ValidateSet('api', 'web', 'any')]
        [string]$Role = 'any',
        [int[]]$KnownTrackedPids = @()
    )

    $hardShellBoundary = @('powershell.exe', 'pwsh.exe', 'explorer.exe', 'conhost.exe', 'windowsterminal.exe', 'code.exe', 'antigravity.exe', 'services.exe', 'svchost.exe')
    $normalizedRoot = $ProjectRoot.TrimEnd('\', '/').ToLowerInvariant().Replace('/', '\')
    $normalizedApiDir = (Join-Path $ProjectRoot "api").ToLowerInvariant().Replace('/', '\')
    $normalizedWebDir = (Join-Path $ProjectRoot "web").ToLowerInvariant().Replace('/', '\')

    $chain = New-Object System.Collections.Generic.List[object]
    $visited = New-Object System.Collections.Generic.HashSet[int]
    $cursor = $ProcessId
    for ($depth = 0; $depth -lt 5 -and $cursor -gt 4; $depth++) {
        if (-not $visited.Add($cursor)) {
            break
        }
        $info = Get-ProcessNodeInfo -ProcessId $cursor
        if ($null -eq $info) {
            break
        }
        $lowerName = $info.Name.ToLowerInvariant()
        if ($depth -gt 0 -and ($hardShellBoundary -contains $lowerName)) {
            break
        }
        if ($depth -gt 0 -and $lowerName -eq 'cmd.exe') {
            $cmdLow = $info.CommandLine.ToLowerInvariant().Replace('/', '\')
            if (-not ($cmdLow.Contains('pnpm') -or $cmdLow.Contains('next') -or $cmdLow.Contains('uvicorn'))) {
                break
            }
        }
        $chain.Add($info)
        if ($info.ParentProcessId -le 4) {
            break
        }
        $cursor = $info.ParentProcessId
    }

    if ($chain.Count -eq 0) {
        return [pscustomobject]@{
            IsProject   = $false
            RootPid     = $ProcessId
            Name        = ""
            CommandLine = ""
        }
    }

    $self = $chain[0]
    $hasTrackedMatch = $false
    $hasApiSignature = $false
    $hasWebSignature = $false
    $rootPid = $ProcessId

    foreach ($node in $chain) {
        $lowerName = $node.Name.ToLowerInvariant()
        $cmdLower = $node.CommandLine.ToLowerInvariant().Replace('/', '\')

        if ($KnownTrackedPids -contains $node.ProcessId) {
            $hasTrackedMatch = $true
        }

        $nodeIsApi = ($cmdLower.Contains('uvicorn') -and $cmdLower.Contains('app.main:app')) -or ($cmdLower.Contains($normalizedApiDir) -and $cmdLower.Contains('uvicorn'))
        $nodeIsWeb = ($cmdLower.Contains($normalizedWebDir) -or $cmdLower.Contains('apps\finance-dashboard\web')) -and ($cmdLower.Contains('next') -or $cmdLower.Contains('pnpm'))

        if ($nodeIsApi) {
            $hasApiSignature = $true
        }
        if ($nodeIsWeb) {
            $hasWebSignature = $true
        }

        if ($lowerName -ne 'cmd.exe' -and -not ($hardShellBoundary -contains $lowerName)) {
            if (($KnownTrackedPids -contains $node.ProcessId) -or $nodeIsApi -or $nodeIsWeb) {
                $rootPid = $node.ProcessId
            }
        }
    }

    $isMatch = $false
    if ($hasTrackedMatch) {
        $isMatch = $true
    }
    elseif ($Role -eq 'api') {
        $isMatch = $hasApiSignature
    }
    elseif ($Role -eq 'web') {
        $isMatch = $hasWebSignature
    }
    else {
        $isMatch = $hasApiSignature -or $hasWebSignature
    }

    return [pscustomobject]@{
        IsProject   = $isMatch
        RootPid     = $rootPid
        Name        = $self.Name
        CommandLine = $self.CommandLine
    }
}

function Stop-ProcessTreeSafe {
    param(
        [int]$ProcessId,
        [string]$Label = "进程"
    )

    $proc = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if ($null -eq $proc) {
        return $false
    }

    Write-Step "正在终止旧 ${Label} 进程树 (PID=$ProcessId)..."
    & taskkill.exe /PID $ProcessId /T /F *> $null
    $deadline = (Get-Date).AddSeconds(6)
    while ((Get-Date) -lt $deadline) {
        if ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
            return $true
        }
        Start-Sleep -Milliseconds 150
    }
    return ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue))
}

function Wait-PortFree {
    param(
        [int]$Port,
        [int]$TimeoutSec = 6
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $pids = @(Get-ListeningPidsOnPort -Port $Port)
        if ($pids.Count -eq 0) {
            return $true
        }
        Start-Sleep -Milliseconds 200
    }
    return (@(Get-ListeningPidsOnPort -Port $Port).Count -eq 0)
}

function Test-PortBindable {
    param([int]$Port)

    if (@(Get-ListeningPidsOnPort -Port $Port).Count -gt 0) {
        return $false
    }

    $listener = $null
    try {
        $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
        $listener.Start()
        return $true
    }
    catch {
        return $false
    }
    finally {
        if ($null -ne $listener) {
            try { $listener.Stop() } catch {}
        }
    }
}

function Find-AvailablePort {
    param(
        [int]$PreferredPort,
        [int]$MaxAttempts = 20,
        [int[]]$ExcludePorts = @()
    )

    for ($offset = 0; $offset -le $MaxAttempts; $offset++) {
        $candidate = $PreferredPort + $offset
        if ($ExcludePorts -contains $candidate) {
            continue
        }
        if (Test-PortBindable -Port $candidate) {
            return $candidate
        }
    }
    throw "在 $PreferredPort..$($PreferredPort + $MaxAttempts) 范围内未找到可用端口。"
}

function Resolve-PortForService {
    param(
        [int]$PreferredPort,
        [string]$ProjectRoot,
        [ValidateSet('api', 'web')]
        [string]$Role,
        [int[]]$KnownTrackedPids = @(),
        [int[]]$ExcludePorts = @(),
        [ref]$CleanedPidsOut
    )

    $pids = @(Get-ListeningPidsOnPort -Port $PreferredPort)
    if ($pids.Count -gt 0) {
        $allOwnedByProject = $true
        $foreignDescriptions = New-Object System.Collections.Generic.List[string]
        $rootsToKill = New-Object System.Collections.Generic.List[int]

        foreach ($p in $pids) {
            $check = Test-IsProjectProcess -ProcessId $p -ProjectRoot $ProjectRoot -Role $Role -KnownTrackedPids $KnownTrackedPids
            if ($check.IsProject) {
                if (-not $rootsToKill.Contains($check.RootPid)) {
                    $rootsToKill.Add($check.RootPid)
                }
            }
            else {
                $allOwnedByProject = $false
                $pName = if ($check.Name) { $check.Name } else { "未知进程" }
                $foreignDescriptions.Add("PID=$p ($pName)")
            }
        }

        if ($allOwnedByProject -and $rootsToKill.Count -gt 0) {
            foreach ($killPid in $rootsToKill) {
                if (Stop-ProcessTreeSafe -ProcessId $killPid -Label $Role.ToUpper()) {
                    $CleanedPidsOut.Value += $killPid
                }
            }
            if (-not (Wait-PortFree -Port $PreferredPort -TimeoutSec 6)) {
                Write-WarnLine "端口 $PreferredPort 释放超时，将尝试自动顺延至其他空闲端口。"
            }
        }
        else {
            Write-WarnLine "端口 $PreferredPort 正被外部程序占用（$($foreignDescriptions -join ', ')），保持不干预并自动寻找空闲端口..."
        }
    }

    if ((-not ($ExcludePorts -contains $PreferredPort)) -and (Test-PortBindable -Port $PreferredPort)) {
        return $PreferredPort
    }

    $nextPort = Find-AvailablePort -PreferredPort ($PreferredPort + 1) -MaxAttempts 20 -ExcludePorts $ExcludePorts
    Write-WarnLine "$($Role.ToUpper()) 默认端口 $PreferredPort 不可用，已自动切换至 $nextPort。"
    return $nextPort
}

function Resolve-ApiPython {
    param([string]$ApiDir)

    $venvPython = Join-Path $ApiDir ".venv\Scripts\python.exe"
    $sitePackages = Join-Path $ApiDir ".venv\Lib\site-packages"
    $pyvenvCfg = Join-Path $ApiDir ".venv\pyvenv.cfg"

    if (Test-Path -LiteralPath $venvPython) {
        & $venvPython -c "import uvicorn, alembic" *> $null
        if ($LASTEXITCODE -eq 0) {
            return [pscustomobject]@{
                PythonExe  = $venvPython
                PythonPath = $ApiDir
            }
        }
    }

    $candidateExes = New-Object System.Collections.Generic.List[string]
    if (Test-Path -LiteralPath $pyvenvCfg) {
        foreach ($line in (Get-Content -LiteralPath $pyvenvCfg -Encoding UTF8)) {
            if ($line -match '^\s*home\s*=\s*(.+)$') {
                $homeDir = $Matches[1].Trim()
                $cfgPython = Join-Path $homeDir "python.exe"
                if (Test-Path -LiteralPath $cfgPython) {
                    $candidateExes.Add($cfgPython)
                }
            }
        }
    }

    foreach ($cmdName in @('python.exe', 'python3.exe')) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($cmd -and -not $candidateExes.Contains($cmd.Source)) {
            $candidateExes.Add($cmd.Source)
        }
    }

    if (Test-Path -LiteralPath $sitePackages) {
        $combinedPath = "$ApiDir;$sitePackages"
        foreach ($exe in $candidateExes) {
            $prevPyPath = $env:PYTHONPATH
            try {
                $env:PYTHONPATH = $combinedPath
                & $exe -c "import uvicorn, alembic" *> $null
                if ($LASTEXITCODE -eq 0) {
                    return [pscustomobject]@{
                        PythonExe  = $exe
                        PythonPath = $combinedPath
                    }
                }
            }
            finally {
                $env:PYTHONPATH = $prevPyPath
            }
        }
    }

    throw "未能定位可用的后端 Python 运行环境（需含 uvicorn 与 alembic）。请先在 api/ 目录执行：uv sync"
}

function Read-RuntimeState {
    param([string]$StatePath)

    if (-not (Test-Path -LiteralPath $StatePath)) {
        return $null
    }
    try {
        $raw = Get-Content -LiteralPath $StatePath -Raw -Encoding UTF8
        if ([string]::IsNullOrWhiteSpace($raw)) {
            return $null
        }
        return ($raw | ConvertFrom-Json)
    }
    catch {
        return $null
    }
}

function Write-RuntimeState {
    param(
        [string]$StatePath,
        [hashtable]$State
    )

    $dir = Split-Path -Parent $StatePath
    if (-not (Test-Path -LiteralPath $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    $json = $State | ConvertTo-Json -Depth 4
    [System.IO.File]::WriteAllText($StatePath, $json, [System.Text.UTF8Encoding]::new($false))
}

function Remove-RuntimeState {
    param([string]$StatePath)
    if (Test-Path -LiteralPath $StatePath) {
        Remove-Item -LiteralPath $StatePath -Force -ErrorAction SilentlyContinue
    }
}

function Get-LogTailText {
    param(
        [string]$LogPath,
        [int]$Lines = 25
    )

    if (-not (Test-Path -LiteralPath $LogPath)) {
        return ""
    }
    return ((Get-Content -LiteralPath $LogPath -Tail $Lines -Encoding UTF8 -ErrorAction SilentlyContinue) -join "`n")
}

function Test-LocalHttpOk {
    param(
        [string]$Url,
        [int]$TimeoutMs = 2000
    )

    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Method = "GET"
        $req.Timeout = $TimeoutMs
        $req.ReadWriteTimeout = $TimeoutMs
        $req.Proxy = [System.Net.GlobalProxySelection]::GetEmptyWebProxy()
        $resp = $req.GetResponse()
        try {
            $code = [int]$resp.StatusCode
            return ($code -ge 200 -and $code -lt 400)
        }
        finally {
            $resp.Close()
        }
    }
    catch {
        return $false
    }
}

function Get-WebSourceVersionStamp {
    param([string]$WebDir)

    $maxTicks = 0L
    $targets = @(
        (Join-Path $WebDir "src"),
        (Join-Path $WebDir "public"),
        (Join-Path $WebDir "next.config.ts"),
        (Join-Path $WebDir "package.json"),
        (Join-Path $WebDir "tsconfig.json"),
        (Join-Path $WebDir "postcss.config.mjs"),
        (Join-Path $WebDir "pnpm-lock.yaml")
    )

    foreach ($t in $targets) {
        if (-not (Test-Path -LiteralPath $t)) {
            continue
        }
        $item = Get-Item -LiteralPath $t -ErrorAction SilentlyContinue
        if ($null -eq $item) {
            continue
        }
        if ($item.PSIsContainer) {
            foreach ($f in (Get-ChildItem -LiteralPath $t -Recurse -File -ErrorAction SilentlyContinue)) {
                if ($f.LastWriteTimeUtc.Ticks -gt $maxTicks) {
                    $maxTicks = $f.LastWriteTimeUtc.Ticks
                }
            }
        }
        elseif ($item.LastWriteTimeUtc.Ticks -gt $maxTicks) {
            $maxTicks = $item.LastWriteTimeUtc.Ticks
        }
    }
    return [string]$maxTicks
}

function Test-NextProdBuildValid {
    param([string]$WebDir)

    $nextDir = Join-Path $WebDir ".next"
    if (-not (Test-Path -LiteralPath $nextDir -PathType Container)) {
        return [pscustomobject]@{
            IsValid = $false
            Reason  = "缺少 .next 构建目录"
        }
    }

    $requiredFiles = @(
        "BUILD_ID",
        "routes-manifest.json",
        "required-server-files.json",
        "prerender-manifest.json"
    )
    foreach ($fileName in $requiredFiles) {
        $filePath = Join-Path $nextDir $fileName
        if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = "缺少生产构建关键文件: .next/$fileName"
            }
        }
    }

    $buildIdPath = Join-Path $nextDir "BUILD_ID"
    $routesManifestPath = Join-Path $nextDir "routes-manifest.json"

    try {
        $buildIdRaw = Get-Content -LiteralPath $buildIdPath -Raw -Encoding UTF8 -ErrorAction Stop
        if ([string]::IsNullOrWhiteSpace($buildIdRaw)) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = ".next/BUILD_ID 内容为空"
            }
        }
    }
    catch {
        return [pscustomobject]@{
            IsValid = $false
            Reason  = "读取 .next/BUILD_ID 失败: $($_.Exception.Message)"
        }
    }

    try {
        $manifestRaw = Get-Content -LiteralPath $routesManifestPath -Raw -Encoding UTF8 -ErrorAction Stop
        $manifest = $manifestRaw | ConvertFrom-Json -ErrorAction Stop
        if ($null -eq $manifest) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = "routes-manifest.json 解析结果为空"
            }
        }

        $dataRoutesProp = $manifest.PSObject.Properties['dataRoutes']
        if ($null -eq $dataRoutesProp) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = "routes-manifest.json 缺少有效的 dataRoutes 字段（疑似被 next dev 覆写）"
            }
        }

        $val = $dataRoutesProp.Value
        $isValidCollection = ($null -ne $val) -and (-not ($val -is [string])) -and (($val -is [System.Array]) -or ($val -is [System.Collections.IEnumerable]))
        if (-not $isValidCollection) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = "routes-manifest.json 缺少有效的 dataRoutes 字段（疑似被 next dev 覆写）"
            }
        }
    }
    catch {
        return [pscustomobject]@{
            IsValid = $false
            Reason  = "解析 .next/routes-manifest.json 失败: $($_.Exception.Message)"
        }
    }

    try {
        $buildIdTime = (Get-Item -LiteralPath $buildIdPath -ErrorAction Stop).LastWriteTimeUtc
        $routesTime = (Get-Item -LiteralPath $routesManifestPath -ErrorAction Stop).LastWriteTimeUtc
        if (($routesTime - $buildIdTime).TotalSeconds -gt 60) {
            return [pscustomobject]@{
                IsValid = $false
                Reason  = ".next 产物在 BUILD_ID 生成后被修改（疑似运行过 dev 模式）"
            }
        }
    }
    catch {
        return [pscustomobject]@{
            IsValid = $false
            Reason  = "校验 .next 文件时间戳失败: $($_.Exception.Message)"
        }
    }

    return [pscustomobject]@{
        IsValid = $true
        Reason  = ""
    }
}

