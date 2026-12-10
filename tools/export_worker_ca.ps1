param([string]$hostName = 'greensync-thpthothiky.netlify.app')
$ErrorActionPreference = 'Stop'
$tcp = [System.Net.Sockets.TcpClient]::new()
$ssl = $null
try {
    $tcp.Connect($hostName, 443)
    $ssl = [System.Net.Security.SslStream]::new($tcp.GetStream(), $false)
    # Uses Windows' trusted certificate store to validate the real Netlify endpoint.
    $ssl.AuthenticateAsClient($hostName)
    $remote = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($ssl.RemoteCertificate)
    $chain = [System.Security.Cryptography.X509Certificates.X509Chain]::new()
    $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
    if (-not $chain.Build($remote)) {
        $details = ($chain.ChainStatus | ForEach-Object { $_.StatusInformation.Trim() }) -join '; '
        throw "Windows could not validate the certificate chain: $details"
    }
    $root = $chain.ChainElements[$chain.ChainElements.Count - 1].Certificate
    $out = Join-Path $PSScriptRoot '..\firmware\history_ca.der'
    [System.IO.File]::WriteAllBytes($out, $root.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    Write-Host "Saved verified CA certificate: $out"
    Write-Host 'Upload firmware/history_ca.der to the YOLO UNO filesystem (root directory).'
}
finally {
    if ($ssl) { $ssl.Dispose() }
    $tcp.Dispose()
}
