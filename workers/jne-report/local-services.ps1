function Get-PenarikanSettings {
    param([string] $ProjectDirectory)

    $webPort = 8010
    $webDriver = 'artisan'
    $phpWorkers = 4
    $fastCgiPort = 0
    $nginxPath = ''
    $environmentFile = Join-Path $ProjectDirectory '.env'
    if (Test-Path -LiteralPath $environmentFile) {
        foreach ($line in Get-Content -LiteralPath $environmentFile) {
            if ($line -match '^\s*LOCAL_WEB_(DRIVER|PHP_WORKERS|FASTCGI_PORT|NGINX_PATH)\s*=\s*(.*?)\s*$') {
                $settingName = $Matches[1]
                $settingValue = $Matches[2].Trim('"', "'")
                switch ($settingName) {
                    'DRIVER' { $webDriver = $settingValue.ToLowerInvariant() }
                    'PHP_WORKERS' { if (![int]::TryParse($settingValue, [ref] $phpWorkers)) { throw 'LOCAL_WEB_PHP_WORKERS must be an integer.' } }
                    'FASTCGI_PORT' { if (![int]::TryParse($settingValue, [ref] $fastCgiPort)) { throw 'LOCAL_WEB_FASTCGI_PORT must be an integer.' } }
                    'NGINX_PATH' { $nginxPath = $settingValue }
                }
            }
            if ($line -match '^\s*SERVER_PORT\s*=\s*(.*?)\s*$') {
                $configuredPort = $Matches[1].Trim('"', "'")
                if (![int]::TryParse($configuredPort, [ref] $webPort)) {
                    throw 'SERVER_PORT must be between 1 and 65535.'
                }
            }
        }
    }
    if ($webPort -lt 1 -or $webPort -gt 65535) {
        throw 'SERVER_PORT must be between 1 and 65535.'
    }
    if ($webDriver -notin @('artisan', 'nginx')) { throw 'LOCAL_WEB_DRIVER must be artisan or nginx.' }
    if ($phpWorkers -lt 1 -or $phpWorkers -gt 8) { throw 'LOCAL_WEB_PHP_WORKERS must be between 1 and 8.' }
    if ($fastCgiPort -ne 0 -and ($fastCgiPort -lt 1024 -or $fastCgiPort + $phpWorkers - 1 -gt 65535)) { throw 'Invalid LOCAL_WEB_FASTCGI_PORT range.' }
    [pscustomobject]@{ WebPort = $webPort; WorkerUrl = "http://127.0.0.1:$webPort"; WebDriver = $webDriver; PhpWorkers = $phpWorkers; FastCgiPort = $fastCgiPort; NginxPath = $nginxPath }
}

function Get-PenarikanServiceProcesses {
    param([object[]] $Processes, [string] $ProjectDirectory, [string] $Service)

    $projectPath = [regex]::Escape($ProjectDirectory.TrimEnd('\', '/'))
    $launcherPath = $projectPath + '[\\/]workers[\\/]jne-report[\\/]start-local\.ps1'
    $artisanPattern = '(?:^|[\s"])' + $projectPath + '[\\/]artisan"?\s+"?(?<artisanCommand>serve|queue:work|schedule:work)"?(?:\s|$)'
    $workerPattern = '(?:^|[\s"])' + $projectPath + '[\\/]workers[\\/]jne-report[\\/]src[\\/]'
    foreach ($process in $Processes) {
        $commandLine = [string] $process.CommandLine
        $processName = [string] $process.Name
        if ($Service -eq 'web') {
            $normalizedCommand = $commandLine.Replace('\', '/')
            $normalizedProject = [regex]::Escape($ProjectDirectory.TrimEnd('\', '/').Replace('\', '/'))
            if (($processName -eq 'nginx.exe' -and $normalizedCommand -match ('(?:^|\s)-p\s+"?' + $normalizedProject + '/storage/app/private/jne-worker/nginx-\d+/')) -or
                ($processName -eq 'php-cgi.exe' -and $normalizedCommand -match ('(?:^|\s)"?doc_root=' + $normalizedProject + '/public(?:"|\s|$)')) -or
                ($processName -match '^(powershell|pwsh)\.exe$' -and $commandLine -notmatch '(?:^|\s)-(?:Command|EncodedCommand|c|e)(?:\s|:)' -and $normalizedCommand -match ('(?:^|\s)-File\s+"?' + $normalizedProject + '/workers/jne-report/start-web\.ps1(?:"|\s|$)'))) {
                $process
                continue
            }
        }
        $launcherPattern = '(?:^|[\s"])-File\s+"?' + $launcherPath + '"?(?:\s|$)'
        $servicePattern = '-Service\s+"?' + [regex]::Escape($Service) + '"?(?:\s|$)'
        if ($processName -match '^(powershell|pwsh)\.exe$' -and
            $commandLine -notmatch '(?:^|\s)-(?:Command|EncodedCommand|c|e)(?:\s|:)' -and
            $commandLine -match $launcherPattern -and $commandLine -match $servicePattern) {
            $process
            continue
        }
        if ($processName -eq 'php.exe' -and $commandLine -match $artisanPattern) {
            $artisanCommand = $Matches.artisanCommand
            $matchesService = switch ($Service) {
                'web' { $artisanCommand -eq 'serve' }
                'scheduler' { $artisanCommand -eq 'schedule:work' }
                'import' { $artisanCommand -eq 'queue:work' -and $commandLine -match '--queue=default,reconciliation,documents,deliveries(?:["\s]|$)' }
                'reconciliation' { $artisanCommand -eq 'queue:work' -and $commandLine -match '--queue=reconciliation(?:["\s]|$)' }
                'documents' { $artisanCommand -eq 'queue:work' -and $commandLine -match '--queue=documents,deliveries(?:["\s]|$)' }
                'notifications' { $artisanCommand -eq 'queue:work' -and $commandLine -match '--queue=(?:[a-z0-9_-]+,)*mobile-push(?:,[a-z0-9_-]+)*(?:["\s]|$)' }
                default { $false }
            }
            if ($matchesService) { $process }
            continue
        }
        $serverPattern = $projectPath + '[\\/]vendor[\\/]laravel[\\/]framework[\\/]src[\\/]Illuminate[\\/]Foundation[\\/]Console[\\/]\.\.[\\/]resources[\\/]server\.php(?:"|\s|$)'
        if ($Service -eq 'web' -and $processName -eq 'php.exe' -and $commandLine -match '(?:^|\s)-S\s+127\.0\.0\.1:\d+(?:\s|$)' -and $commandLine -match $serverPattern) {
            $process
        }
        if ($processName -eq 'node.exe') {
            if ($Service -eq 'apex' -and $commandLine -match ($workerPattern + '(?:apex-pool|worker)\.mjs(?:"|\s|$)')) { $process }
            if ($Service -eq 'hybrid' -and $commandLine -match ($workerPattern + 'hybrid-cli\.mjs(?:"|\s|$)') -and $commandLine -match '--serve(?:["\s]|$)') { $process }
        }
    }
}

function Test-PenarikanTcpPort {
    param([int] $Port)

    $client = [Net.Sockets.TcpClient]::new()
    try {
        $connection = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        try {
            if (!$connection.AsyncWaitHandle.WaitOne(250)) { return $false }
            $client.EndConnect($connection)
            return $client.Connected
        } finally {
            $connection.AsyncWaitHandle.Close()
        }
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Get-PenarikanWebListener {
    param([object[]] $Processes, [string] $ProjectDirectory, [int] $Port)

    if (!(Test-PenarikanTcpPort -Port $Port)) { return }
    $webProcesses = @(Get-PenarikanServiceProcesses -Processes $Processes -ProjectDirectory $ProjectDirectory -Service web)
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -gt 0 } | Select-Object -First 1
    if ($listener) {
        if ($listener.OwningProcess -notin @($webProcesses.ProcessId)) {
            throw "Port $Port is owned by another application (PID $($listener.OwningProcess))."
        }
        return [pscustomobject]@{ ProcessId = $listener.OwningProcess }
    }

    # Windows may omit a reachable listener from its TCP inventory. Require the project's PHP server on this exact port.
    $server = $webProcesses | Where-Object {
        $_.Name -eq 'php.exe' -and $_.CommandLine -match "(?:^|\s)-S\s+127\.0\.0\.1:$Port(?:\s|$)"
    } | Select-Object -First 1
    if (!$server) {
        throw "Port $Port is reachable, but its owner could not be verified as this project's web server. No additional web server was started."
    }
    [pscustomobject]@{ ProcessId = $server.ProcessId }
}

function Wait-PenarikanWebServer {
    param([string] $ProjectDirectory, [int] $Port, [Diagnostics.Process] $Supervisor, [int] $TimeoutSeconds = 15)

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $processes = @(Get-CimInstance Win32_Process)
        $listener = Get-PenarikanWebListener -Processes $processes -ProjectDirectory $ProjectDirectory -Port $Port
        if ($listener) { return $listener }
        if ($Supervisor -and $Supervisor.HasExited) { break }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    throw "Web server did not start on port $Port. Check $(Join-Path $ProjectDirectory 'storage/app/private/jne-worker') (local-web-* and supervisor-web-* logs)."
}

function Get-PenarikanProcessTree {
    param([object[]] $Processes, [object[]] $Roots)

    $byId = @{}
    $rootIds = @{}
    foreach ($process in $Processes) { $byId[[string] $process.ProcessId] = $process }
    foreach ($root in $Roots) { $rootIds[[string] $root.ProcessId] = $true }
    $selected = @{}
    $pending = [Collections.Generic.Queue[object]]::new()
    foreach ($root in $Roots) {
        $parentKey = [string] $root.ParentProcessId
        $visited = @{}
        $hasRootAncestor = $false
        while ($byId.ContainsKey($parentKey) -and !$visited.ContainsKey($parentKey)) {
            $visited[$parentKey] = $true
            if ($rootIds.ContainsKey($parentKey)) { $hasRootAncestor = $true; break }
            $parentKey = [string] $byId[$parentKey].ParentProcessId
        }
        if (!$hasRootAncestor) { $pending.Enqueue($root) }
    }
    while ($pending.Count -gt 0) {
        $process = $pending.Dequeue()
        $processKey = [string] $process.ProcessId
        if ($selected.ContainsKey($processKey)) { continue }
        $selected[$processKey] = $true
        $process
        foreach ($child in $Processes) {
            if ($child.ParentProcessId -eq $process.ProcessId -and
                (!$process.CreationDate -or !$child.CreationDate -or $child.CreationDate -ge $process.CreationDate)) {
                $pending.Enqueue($child)
            }
        }
    }
}

function Stop-PenarikanProcesses {
    param(
        [string] $ProjectDirectory,
        [switch] $CheckOnly,
        [ValidateSet('web', 'scheduler', 'import', 'reconciliation', 'documents', 'notifications', 'apex', 'hybrid')]
        [string[]] $Services = @('web', 'scheduler', 'import', 'reconciliation', 'documents', 'notifications', 'apex', 'hybrid')
    )

    $processes = @(Get-CimInstance Win32_Process)
    $roots = @(
        foreach ($serviceName in $Services) {
            Get-PenarikanServiceProcesses -Processes $processes -ProjectDirectory $ProjectDirectory -Service $serviceName
        }
    )
    $tree = @(Get-PenarikanProcessTree -Processes $processes -Roots $roots)
    if (!$tree) { Write-Host 'No project background processes are running.'; return }
    if ($CheckOnly) {
        foreach ($process in $tree) {
            Write-Host "Would stop $($process.Name) (PID $($process.ProcessId))."
        }
        return
    }
    for ($attempt = 0; $attempt -lt 3; $attempt++) {
        foreach ($process in $tree) {
            $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($process.ProcessId)" -ErrorAction Stop
            if (!$current -or $current.CreationDate -ne $process.CreationDate) { continue }
            try {
                Stop-Process -Id $process.ProcessId -ErrorAction Stop
            } catch {
                if (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue) { throw }
                continue
            }
            Write-Host "Stopped $($process.Name) (PID $($process.ProcessId))."
        }
        $processes = @(Get-CimInstance Win32_Process)
        $tree = @(Get-PenarikanProcessTree -Processes $processes -Roots $tree)
        $survivors = @($tree | Where-Object {
            $known = $_
            $processes | Where-Object { $_.ProcessId -eq $known.ProcessId -and $_.CreationDate -eq $known.CreationDate }
        })
        if (!$survivors) { return }
    }
    throw 'Some project processes are still running. Check permissions and run stop again.'
}

function Get-PenarikanHybridHeartbeat {
    param([string] $ProjectDirectory, [int] $ProcessId)

    $telemetryPath = Join-Path $ProjectDirectory 'storage/app/private/operations-telemetry'
    $enabled = $true
    foreach ($environmentPath in @((Join-Path $ProjectDirectory '.env'), (Join-Path $ProjectDirectory 'workers/jne-report/.env'), (Join-Path $ProjectDirectory 'workers/jne-report/.env.hybrid'))) {
        if (!(Test-Path -LiteralPath $environmentPath)) { continue }
        foreach ($line in Get-Content -LiteralPath $environmentPath) {
            if ($line -match '^\s*CONTROL_CENTER_PATH\s*=\s*(.*?)\s*$') { $telemetryPath = $Matches[1].Trim('"', "'") }
            if ($line -match '^\s*CONTROL_CENTER_ENABLED\s*=\s*(.*?)\s*$') { $enabled = $Matches[1].Trim('"', "'").ToLowerInvariant() -ne 'false' }
        }
    }
    if (![IO.Path]::IsPathRooted($telemetryPath)) { $telemetryPath = Join-Path (Join-Path $ProjectDirectory 'workers/jne-report') $telemetryPath }
    $workerPath = Join-Path $telemetryPath 'workers'
    $fresh = $false
    if (Test-Path -LiteralPath $workerPath) {
        foreach ($file in @(Get-ChildItem -LiteralPath $workerPath -File -Filter '*.json' | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 128)) {
            try {
                $observation = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json
                if ($observation.pid -ne $ProcessId -or $observation.runtime -ne 'Node Hybrid') { continue }
                $observedAt = if ($observation.observed_at -is [DateTime]) { $observation.observed_at.ToUniversalTime() } else { [DateTimeOffset]::Parse($observation.observed_at).UtcDateTime }
                $age = ([DateTime]::UtcNow - $observedAt).TotalSeconds
                $fresh = $age -ge 0 -and $age -le 90 -and $observation.state -ne 'STOPPED'
                break
            } catch { continue }
        }
    }
    [pscustomobject]@{ Enabled = $enabled; Fresh = $fresh }
}

function Set-PenarikanTunnelState {
    param([ValidateSet('Start', 'Stop', 'Status')] [string] $Action, [switch] $CheckOnly)

    $tunnel = Get-Service -Name Cloudflared -ErrorAction SilentlyContinue
    if (!$tunnel) {
        Write-Warning 'Cloudflared Windows service is not installed. Configure the named tunnel first.'
        return
    }
    if ($Action -eq 'Status') { Write-Host "cloudflare: $($tunnel.Status) (Windows service Cloudflared)."; return }
    if ($CheckOnly) { Write-Host "cloudflare: would $($Action.ToLower()) Windows service Cloudflared."; return }
    try {
        if ($Action -eq 'Start' -and $tunnel.Status -ne 'Running') { Start-Service -Name Cloudflared -ErrorAction Stop }
        if ($Action -eq 'Stop' -and $tunnel.Status -ne 'Stopped') { Stop-Service -Name Cloudflared -ErrorAction Stop }
        $tunnel.Refresh()
        Write-Host "cloudflare: $($tunnel.Status)."
    } catch {
        throw "Could not $($Action.ToLower()) Cloudflared. Run penarikan-$($Action.ToLower()).bat as Administrator. $($_.Exception.Message)"
    }
}
