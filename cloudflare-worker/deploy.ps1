$ErrorActionPreference = "Continue"

Write-Host "=== Awase Profiles Cloudflare Worker Setup ===" -ForegroundColor Cyan

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js / npm not found in PATH." -ForegroundColor Red
    exit 1
}

Push-Location $PSScriptRoot
try {
    if (-not (Test-Path "node_modules")) {
        Write-Host "1. Installing Wrangler..." -ForegroundColor Yellow
        npm.cmd install
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    Write-Host "2. Checking Cloudflare login..." -ForegroundColor Yellow
    $who = cmd /c "npx.cmd wrangler whoami 2>&1" | Out-String
    if ($who -match "not authenticated|You are not logged in|ERROR") {
        npx.cmd wrangler login
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    Write-Host "3. Ensuring D1 database 'awase-profiles'..." -ForegroundColor Yellow
    $d1Json = cmd /c "npx.cmd wrangler d1 list --json 2>nul" | Out-String
    $d1List = @()
    if ($d1Json.Trim()) {
        $d1List = $d1Json | ConvertFrom-Json
    }
    $db = $d1List | Where-Object { $_.name -eq "awase-profiles" } | Select-Object -First 1
    if (-not $db) {
        npx.cmd wrangler d1 create awase-profiles
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        $d1Json = cmd /c "npx.cmd wrangler d1 list --json 2>nul" | Out-String
        $d1List = $d1Json | ConvertFrom-Json
        $db = $d1List | Where-Object { $_.name -eq "awase-profiles" } | Select-Object -First 1
    }

    if (-not $db) {
        Write-Host "Failed to create or find D1 database 'awase-profiles'." -ForegroundColor Red
        exit 1
    }

    $toml = Get-Content "wrangler.toml" -Raw
    $toml = $toml -replace 'database_id\s*=\s*"[^"]*"', "database_id = `"$($db.uuid)`""
    Set-Content "wrangler.toml" $toml -NoNewline

    Write-Host "4. Applying D1 schema..." -ForegroundColor Yellow
    npx.cmd wrangler d1 execute awase-profiles --remote --file=./schema.sql --yes
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "5. Setting JWT_SECRET..." -ForegroundColor Yellow
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [Convert]::ToBase64String($bytes)
    $secret | npx.cmd wrangler secret put JWT_SECRET
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "6. Deploying Worker..." -ForegroundColor Yellow
    npx.cmd wrangler deploy
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "`nDone! Copy the *.workers.dev URL above." -ForegroundColor Green
}
finally {
    Pop-Location
}
