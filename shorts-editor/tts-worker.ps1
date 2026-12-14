# Persistent Windows SAPI TTS worker. Reads one JSON job per line on stdin, writes "OK <path>" or "ERR <msg>".
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  try {
    $job = $line | ConvertFrom-Json
    if ($job.cmd -eq 'voices') {
      $names = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Culture.Name })
      [Console]::Out.WriteLine('OK ' + ($names -join ';'))
      [Console]::Out.Flush()
      continue
    }
    if ($job.voice) { try { $synth.SelectVoice([string]$job.voice) } catch {} }
    $synth.Rate = [int]$job.rate
    $text = [System.Security.SecurityElement]::Escape([string]$job.text)
    $pitch = [int]$job.pitch
    $pitchStr = if ($pitch -ge 0) { "+$pitch%" } else { "$pitch%" }
    $lang = if ($synth.Voice.Culture) { $synth.Voice.Culture.Name } else { 'ko-KR' }
    $ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$lang'><prosody pitch='$pitchStr'>$text</prosody></speak>"
    $synth.SetOutputToWaveFile([string]$job.out, $fmt)
    $synth.SpeakSsml($ssml)
    $synth.SetOutputToNull()
    [Console]::Out.WriteLine('OK ' + $job.out)
  } catch {
    try { $synth.SetOutputToNull() } catch {}
    [Console]::Out.WriteLine('ERR ' + ($_.Exception.Message -replace "`r?`n", ' '))
  }
  [Console]::Out.Flush()
}
