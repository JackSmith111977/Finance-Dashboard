param(
    [switch]$StopDb
)

$ErrorActionPreference = 'Continue'
Set-StrictMode -Version Latest

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$RuntimeDir = Join-Path $ProjectRoot "local\runtime"
$StatePath = Join-Path $RuntimeDir "pids.json"

. (Join-Path $ScriptDir "common.ps1")

Write-Host ""
Write-Step "正在停止 Finance Dashboard 运行中服务..."

$prevState = Read-RuntimeState -StatePath $StatePath
$knownTrackedPids = New-Object System.Collections.Generic.List[int]
$stoppedPids = New-Object System.Collections.Generic.List[int]

if ($null -ne $prevState) {
    foreach ($propName in @('web_pid', 'api_pid')) {
        $prop = $prevState.PSObject.Properties[$propName]
        if ($null -ne $prop -and $null -ne $prop.Value) {
            $oldPid = [int]$prop.Value
            if ($oldPid -gt 4) {
                $knownTrackedPids.Add($oldPid)
                $role = if ($propName -eq 'web_pid') { 'web' } else { 'api' }
                $chk = Test-IsProjectProcess -ProcessId $oldPid -ProjectRoot $ProjectRoot -Role $role -KnownTrackedPids @($oldPid)
                if ($chk.IsProject -and -not $stoppedPids.Contains($chk.RootPid)) {
                    if (Stop-ProcessTreeSafe -ProcessId $chk.RootPid -Label $role.ToUpper()) {
                        $stoppedPids.Add($chk.RootPid) | Out-Null
                    }
                }
            }
        }
    }
}

$envMap = Read-DotEnvFile -Path (Join-Path $ProjectRoot ".env")
$baseApiPort = Get-ConfigInt -EnvMap $envMap -Key "API_PORT" -DefaultValue 8000
$baseWebPort = Get-ConfigInt -EnvMap $envMap -Key "WEB_PORT" -DefaultValue 3000

$portsToScan = New-Object System.Collections.Generic.List[int]
foreach ($p in ($baseApiPort..($baseApiPort + 10))) { $portsToScan.Add($p) }
foreach ($p in ($baseWebPort..($baseWebPort + 10))) {
    if (-not $portsToScan.Contains($p)) { $portsToScan.Add($p) }
}
if ($null -ne $prevState) {
    foreach ($pKey in @('api_port', 'web_port')) {
        $prop = $prevState.PSObject.Properties[$pKey]
        if ($null -ne $prop -and $null -ne $prop.Value) {
            $val = [int]$prop.Value
            if ($val -gt 0 -and -not $portsToScan.Contains($val)) { $portsToScan.Add($val) }
        }
    }
}

foreach ($port in $portsToScan) {
    foreach ($p in (Get-ListeningPidsOnPort -Port $port)) {
        $chk = Test-IsProjectProcess -ProcessId $p -ProjectRoot $ProjectRoot -Role 'any' -KnownTrackedPids $knownTrackedPids.ToArray()
        if ($chk.IsProject -and -not $stoppedPids.Contains($chk.RootPid)) {
            if (Stop-ProcessTreeSafe -ProcessId $chk.RootPid -Label "端口 $port 服务") {
                $stoppedPids.Add($chk.RootPid) | Out-Null
            }
            Wait-PortFree -Port $port -TimeoutSec 5 | Out-Null
        }
    }
}

Remove-RuntimeState -StatePath $StatePath

if ($stoppedPids.Count -gt 0) {
    Write-Ok "已终止项目进程 PID: $($stoppedPids -join ', ')"
}
else {
    Write-Ok "未检测到运行中的项目前后端进程"
}

if ($StopDb) {
    $dockerCmd = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($null -eq $dockerCmd) {
        $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    }
    if ($null -ne $dockerCmd) {
        Write-Step "正在停止 PostgreSQL 容器..."
        Push-Location $ProjectRoot
        try {
            & $dockerCmd.Source compose stop
            if ($LASTEXITCODE -eq 0) {
                Write-Ok "PostgreSQL 容器已停止"
            }
            else {
                Write-WarnLine "docker compose stop 返回非零退出码 ($LASTEXITCODE)"
            }
        }
        finally {
            Pop-Location
        }
    }
    else {
        Write-WarnLine "未找到 docker 命令，跳过停止数据库容器"
    }
}

exit 0
