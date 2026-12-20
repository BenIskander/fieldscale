# Run only inside the fresh disposable Windows Sandbox guest.
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$account = ($identity -split '\\')[-1]
$setup = 'C:\FieldscaleInput\FieldscaleSetup.exe'
$results = 'C:\FieldscaleResults'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or $account -ne 'WDAGUtilityAccount' -or
    -not (Test-Path -LiteralPath $setup -PathType Leaf) -or
    -not (Test-Path -LiteralPath $results -PathType Container)) {
    throw 'Refusing to run outside the designated disposable guest.'
}

$log = Join-Path $results 'lifecycle.log'
$install = Join-Path $env:LOCALAPPDATA 'Programs\Fieldscale'
$appData = Join-Path $env:APPDATA 'Fieldscale'
$marker = Join-Path $appData ('guest-lifecycle-' + [Guid]::NewGuid().ToString('N') + '.txt')
$classes = 'HKCU:\Software\Classes'
$extension = Join-Path $classes '.fieldscale'
$otherId = 'FieldscaleGuestFixture.Other'
$otherKey = Join-Path $classes $otherId
$failures = 0
$createdOther = $false
$installed = $false

function Write-LifecycleLog([string] $message) {
    Add-Content -LiteralPath $log -Encoding UTF8 -Value ((Get-Date -Format o) + ' ' + $message)
}
function Assert-Lifecycle([bool] $condition, [string] $message) {
    if (-not $condition) { throw $message }
    Write-LifecycleLog ('PASS ' + $message)
}
function Get-Association {
    if (-not (Test-Path -LiteralPath $extension)) { return '' }
    return [string](Get-Item -LiteralPath $extension).GetValue('')
}
function Invoke-Installer([string] $file, [string[]] $arguments) {
    Write-LifecycleLog ('START ' + [IO.Path]::GetFileName($file) + ' ' + ($arguments -join ' '))
    $process = Start-Process -FilePath $file -ArgumentList $arguments -WindowStyle Hidden -PassThru
    $null = $process.Handle
    if (-not $process.WaitForExit(180000)) {
        $process.Kill()
        throw 'Installer process exceeded 180 seconds.'
    }
    $process.Refresh()
    if ($process.ExitCode -ne 0) { throw ('Installer exit code ' + $process.ExitCode) }
    Write-LifecycleLog 'PASS process exited successfully'
}
function Get-Uninstaller {
    $files = @(Get-ChildItem -LiteralPath $install -Filter 'Uninstall*.exe' -File -ErrorAction SilentlyContinue)
    if ($files.Count -ne 1) { throw 'Expected exactly one Fieldscale uninstaller.' }
    return $files[0].FullName
}
function Remove-GuestInstall {
    if (Test-Path -LiteralPath $install -PathType Container) {
        $uninstaller = Get-Uninstaller
        Invoke-Installer $uninstaller @('/S')
    }
}

Write-LifecycleLog 'BEGIN disposable guest lifecycle'
if ((Test-Path -LiteralPath $install) -or (Test-Path -LiteralPath $extension) -or
    (Test-Path -LiteralPath $otherKey) -or
    (Test-Path -LiteralPath (Join-Path $classes 'Fieldscale.Project'))) {
    Write-LifecycleLog 'FAIL guest is not fresh; existing installation or association left untouched'
    throw 'Guest is not fresh. Existing installation or association will not be modified.'
}
try {
    Invoke-Installer $setup @('/S', '/Associate')
    $installed = $true
    Assert-Lifecycle (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe') -PathType Leaf) 'Application installed per user'
    Assert-Lifecycle ((Get-Association) -eq 'Fieldscale.Project') 'Opt-in association registered'
    $commandKey = Join-Path $classes 'Fieldscale.Project\shell\open\command'
    Assert-Lifecycle (Test-Path -LiteralPath $commandKey) 'Project open command registered'
    $command = [string](Get-Item -LiteralPath $commandKey).GetValue('')
    Assert-Lifecycle ($command -like '*Fieldscale.exe*') 'Open command points to Fieldscale'

    New-Item -ItemType Directory -Path $appData -Force | Out-Null
    Set-Content -LiteralPath $marker -Encoding UTF8 -Value 'Fieldscale disposable lifecycle marker'
    Invoke-Installer $setup @('/S', '/Associate')
    Assert-Lifecycle (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe') -PathType Leaf) 'Silent upgrade installed application'
    Assert-Lifecycle ((Get-Association) -eq 'Fieldscale.Project') 'Association survives silent upgrade'
    Assert-Lifecycle (Test-Path -LiteralPath $marker -PathType Leaf) 'App data survives silent upgrade'
    Remove-GuestInstall
    $installed = $false
    Assert-Lifecycle (-not (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe'))) 'Application uninstalled'
    Assert-Lifecycle ((Get-Content -LiteralPath $marker -Raw).Trim() -eq 'Fieldscale disposable lifecycle marker') 'App data preserved by uninstall'
    Assert-Lifecycle ((Get-Association) -ne 'Fieldscale.Project') 'Uninstall removes its association'
} catch {
    $failures++
    Write-LifecycleLog ('FAIL primary lifecycle: ' + $_.Exception.Message)
}

try {
    if ($installed -or (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe'))) {
        Remove-GuestInstall
        $installed = $false
    }
    if (Test-Path -LiteralPath $extension) {
        $value = Get-Association
        if ($value -and $value -ne 'Fieldscale.Project') { throw 'Unexpected existing handler; leaving it untouched.' }
    }
    New-Item -Path $otherKey -Force | Out-Null
    $createdOther = $true
    $otherCommand = Join-Path $otherKey 'shell\open\command'
    New-Item -Path $otherCommand -Force | Out-Null
    (Get-Item -LiteralPath $otherCommand).SetValue('', ('"' + (Join-Path $env:WINDIR 'System32\notepad.exe') + '" "%1"'))
    New-Item -Path $extension -Force | Out-Null
    (Get-Item -LiteralPath $extension).SetValue('', $otherId)
    Assert-Lifecycle ((Get-Association) -eq $otherId) 'Synthetic alternate handler configured'
    # No association opt-in for this installation.
    Invoke-Installer $setup @('/S')
    $installed = $true
    Assert-Lifecycle (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe') -PathType Leaf) 'Separate silent installation succeeded'
    Assert-Lifecycle ((Get-Association) -eq $otherId) 'Alternate handler preserved on install'
    Remove-GuestInstall
    $installed = $false
    Assert-Lifecycle ((Get-Association) -eq $otherId) 'Alternate handler preserved on uninstall'
} catch {
    $failures++
    Write-LifecycleLog ('FAIL alternate handler lifecycle: ' + $_.Exception.Message)
} finally {
    if (Test-Path -LiteralPath (Join-Path $install 'Fieldscale.exe') -PathType Leaf) {
        try { Remove-GuestInstall } catch {
            $failures++
            Write-LifecycleLog ('FAIL cleanup uninstall: ' + $_.Exception.Message)
        }
    }
    if ($createdOther) {
        if ((Get-Association) -eq $otherId) { Remove-Item -LiteralPath $extension -Force }
        Remove-Item -LiteralPath $otherKey -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-LifecycleLog ('END failures=' + $failures)
}
if ($failures -gt 0) { exit 1 }
exit 0
