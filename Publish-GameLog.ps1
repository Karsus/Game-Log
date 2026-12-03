# Promote the pushed Dev branch to Publish/Online without switching the local checkout.
[CmdletBinding(SupportsShouldProcess)]
param()

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$publishRef = 'refs/heads/Publish/Online'

function Invoke-Git([string[]]$Arguments) {
    $result = & git -C $PSScriptRoot @Arguments
    if ($LASTEXITCODE -ne 0) { throw "git $($Arguments[0]) failed (exit $LASTEXITCODE)." }
    return $result
}

function Test-Ancestor($Older, $Newer) {
    & git -C $PSScriptRoot merge-base --is-ancestor $Older $Newer
    switch ($LASTEXITCODE) {
        0 { return $true }
        1 { return $false }
        default { throw 'Could not compare the branch histories.' }
    }
}

Invoke-Git @('fetch', '--no-tags', 'origin',
    'refs/heads/Dev:refs/remotes/origin/Dev',
    'refs/heads/Publish/Online:refs/remotes/origin/Publish/Online')
$dev = Invoke-Git @('rev-parse', 'refs/remotes/origin/Dev')
$online = Invoke-Git @('rev-parse', 'refs/remotes/origin/Publish/Online')

if (Invoke-Git @('status', '--porcelain')) {
    Write-Host 'The working tree has local changes. This promotion uses only what you have pushed to origin/Dev.'
}
if ((Invoke-Git @('branch', '--list', 'Dev')) -and
    [int](Invoke-Git @('rev-list', '--count', "$dev..refs/heads/Dev")) -gt 0) {
    Write-Warning 'Your local Dev has commits that are absent from origin/Dev. Push them first to include them.'
}
if (Test-Ancestor $dev $online) {
    Write-Host 'Publish/Online already contains origin/Dev. No build was triggered.'
    return
}

Write-Host 'Changes to publish:'
Invoke-Git @('log', '--oneline', '--no-decorate', "$online..$dev")
$fastForward = Test-Ancestor $online $dev
if (-not $fastForward) {
    # Prepare a clean merge without touching the user's files or staging area.
    $mergeResult = & git -C $PSScriptRoot merge-tree --write-tree $online $dev
    if ($LASTEXITCODE -ne 0) {
        $mergeResult | Select-Object -Skip 1 | Out-Host
        throw 'Could not merge the branches cleanly. Resolve the conflict in a pull request with Publish/Online as its base.'
    }
    $tree = @($mergeResult)[0]
}

if (-not $PSCmdlet.ShouldProcess('origin/Publish/Online', "Promote origin/Dev at $dev")) { return }
$target = $dev
if (-not $fastForward) {
    $target = Invoke-Git @('commit-tree', $tree, '-p', $online, '-p', $dev, '-m', 'Merge Dev into Publish/Online')
}
# Require both forward history and the exact remote tip observed at fetch.
if (-not (Test-Ancestor $online $target)) { throw 'The promotion would discard published history.' }
Invoke-Git @('push', "--force-with-lease=${publishRef}:$online", 'origin', "${target}:$publishRef")
Write-Host "Published $target to Publish/Online. GitHub Actions will test and build this revision."
