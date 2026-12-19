# Run by the diagnostic launcher with Windows PowerShell, against its own app.
# No HTTP client/decoder: preserve the NetworkStream bytes, including chunks.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This capture is for the disposable CI runner only' }
$captureDir = $env:OPDS_MCP_CAPTURE_OUTPUT
if (-not $captureDir -or -not (Test-Path -LiteralPath $captureDir -PathType Container)) {
    throw 'The launcher must supply an existing capture directory'
}
@{
    powershell = $PSVersionTable.PSVersion.ToString()
    clr = [Environment]::Version.ToString()
    os = [Environment]::OSVersion.VersionString
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $captureDir 'dotnet-runtime.json') -Encoding UTF8

$body = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$request = "POST /mcp HTTP/1.1`r`nHost: 127.0.0.1:9223`r`nContent-Type: application/json`r`nContent-Length: $($bodyBytes.Length)`r`nConnection: close`r`n`r`n"
[byte[]]$requestBytes = [System.Text.Encoding]::ASCII.GetBytes($request) + $bodyBytes
[System.IO.File]::WriteAllBytes((Join-Path $captureDir 'dotnet-request.bin'), $requestBytes)

$client = New-Object System.Net.Sockets.TcpClient
$memory = New-Object System.IO.MemoryStream
try {
    $connection = $client.ConnectAsync('127.0.0.1', 9223)
    if (-not $connection.Wait(10000)) { throw 'TCP connect timed out' }
    $client.SendTimeout = 10000
    $stream = $client.GetStream()
    $stream.Write($requestBytes, 0, $requestBytes.Length)
    $buffer = New-Object byte[] 8192
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while ($true) {
        $remaining = ($deadline - [DateTime]::UtcNow).TotalMilliseconds
        if ($remaining -le 0) { throw 'TCP response exceeded deadline' }
        $stream.ReadTimeout = [Math]::Max(1, [int]$remaining)
        $count = $stream.Read($buffer, 0, $buffer.Length)
        if ($count -eq 0) { break }
        $memory.Write($buffer, 0, $count)
        if ($memory.Length -gt 1MB) { throw 'Initialize response exceeds 1 MiB' }
    }
} finally {
    $client.Close()
    # Keep partial bytes when Read fails; do not turn a timeout into success.
    [System.IO.File]::WriteAllBytes((Join-Path $captureDir 'dotnet-response.bin'), $memory.ToArray())
    $memory.Dispose()
}
