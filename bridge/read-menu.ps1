# Windows PowerShell 5.1, in-memory, one PNG via stdin. No image or OCR log files.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.DataWriter,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$bridge=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
 $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-SalaOperation($operation,[type]$kind){
 $task=$bridge.MakeGenericMethod($kind).Invoke($null,@($operation))
 $task.GetAwaiter().GetResult()
}
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if($null -eq $engine){exit 3}
$stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$writer=[Windows.Storage.Streams.DataWriter]::new($stream)
$writer.WriteBytes([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$null=Wait-SalaOperation ($writer.StoreAsync()) ([uint32])
$null=$writer.DetachStream()
$writer.Dispose()
$stream.Seek(0)
$decoder=Wait-SalaOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap=Wait-SalaOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result=Wait-SalaOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$rows=@()
foreach($line in $result.Lines){
 if($line.Words.Count -eq 0){continue}
 $left=100000;$top=100000;$right=0;$bottom=0
 foreach($word in $line.Words){
  $rect=$word.BoundingRect
  $left=[Math]::Min([double]$left,[double]$rect.X)
  $top=[Math]::Min([double]$top,[double]$rect.Y)
  $right=[Math]::Max([double]$right,[double]($rect.X+$rect.Width))
  $bottom=[Math]::Max([double]$bottom,[double]($rect.Y+$rect.Height))
 }
 $rows+=,@($line.Text,$left,$top,($right-$left),($bottom-$top))
}
$bitmap.Dispose()
$stream.Dispose()
[Console]::Write((ConvertTo-Json -InputObject $rows -Depth 4 -Compress))
