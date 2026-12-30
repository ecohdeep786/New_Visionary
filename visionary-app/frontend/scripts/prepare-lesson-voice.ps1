# Internal, non-interactive worker for prepare-lesson-voice.mjs. No audio device,
# filesystem destination, network, or user-supplied file paths.
$ErrorActionPreference = 'Stop'
if (-not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected) {
    throw 'Run prepare-lesson-voice.mjs instead.'
}
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$lines = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
Add-Type -AssemblyName System.Speech
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $speaker.SelectVoice('Microsoft Zira Desktop')
    if ($speaker.Voice.Name -ne 'Microsoft Zira Desktop') { throw 'Missing offline Zira Desktop voice.' }
    $speaker.Rate = -1
    foreach ($line in $lines) {
        $wave = New-Object System.IO.MemoryStream
        try {
            $speaker.SetOutputToWaveStream($wave)
            $speaker.Speak([string]$line)
            $speaker.SetOutputToNull()
            [Console]::Out.WriteLine([Convert]::ToBase64String($wave.ToArray()))
        } finally {
            $wave.Dispose()
        }
    }
} finally {
    $speaker.Dispose()
}
