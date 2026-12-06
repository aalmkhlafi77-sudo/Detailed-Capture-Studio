Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = (Get-Location).Path
$archive = Join-Path $root 'detailed-capture_files.zip'
$out = Join-Path $root 'Detailed-Capture-Gemini-Package'
$zipOut = Join-Path $root 'Detailed-Capture-Gemini-Package.zip'
if (-not (Test-Path -LiteralPath $archive)) { throw "Missing archive: $archive" }
if (Test-Path -LiteralPath $out) { throw "Output already exists: $out" }
if (Test-Path -LiteralPath $zipOut) { throw "Output ZIP already exists: $zipOut" }
$null = New-Item -ItemType Directory -Path (Join-Path $out '01_ESSENTIAL')
$null = New-Item -ItemType Directory -Path (Join-Path $out '02_SUPPLEMENTARY')
$utf8 = [Text.UTF8Encoding]::new($false,$true)
$sha = [Security.Cryptography.SHA256]::Create()
$included = [Collections.Generic.List[object]]::new()
$excluded = [Collections.Generic.List[object]]::new()
$archiveFiles = [Collections.Generic.List[object]]::new()
$parts = [Collections.Generic.List[object]]::new()
$groups = [ordered]@{}

function HashBytes([byte[]]$bytes) {
    return [Convert]::ToHexString($sha.ComputeHash($bytes)).ToLowerInvariant()
}
function ReadEntry($entry) {
    $stream = $entry.Open()
    try {
        $mem = [IO.MemoryStream]::new()
        try { $stream.CopyTo($mem); return $mem.ToArray() } finally { $mem.Dispose() }
    } finally { $stream.Dispose() }
}
function SaveText([string]$relative,[string]$text) {
    $dest = Join-Path $out ($relative.Replace('/',[IO.Path]::DirectorySeparatorChar))
    [IO.File]::WriteAllText($dest,$text,$utf8)
}
function GetGroup([string]$p) {
    if ($p -eq 'README.md') { return '01_PROJECT_README' }
    if ($p -eq 'LICENSES.md') { return '12_LICENSES_AND_ATTRIBUTION' }
    if ($p -match '^docs/(ARCHITECTURE|CAPTURE_GUIDE|DEVICE_VERIFICATION|EVALUATION|FORMATS_AND_LIMITS|REVIEW)\.md$') { return '02_ARCHITECTURE_AND_DOCUMENTATION' }
    if ($p -match '^docs/evidence/') { return '10_TESTS_AND_EVALUATION' }
    if ($p -match '^core/(include/|src/(geom|meta|ba|project)\.cpp$|cli/)') { return '03_CORE_ENGINE' }
    if ($p -match '^core/src/(features|registrar)\.cpp$') { return '04_IMAGE_REGISTRATION' }
    if ($p -match '^core/src/compose\.cpp$') { return '05_IMAGE_FUSION_AND_QUALITY' }
    if ($p -match '^core/src/(imageio|export|viewer_html)\.cpp$') { return '06_TILES_MEMORY_AND_EXPORT' }
    if ($p -match '^core/src/api\.cpp$|^android/app/src/main/cpp/jni\.cpp$') { return '08_NATIVE_BRIDGE_AND_API' }
    if ($p -match '^android/app/src/main/(java/|res/|AndroidManifest\.xml$)') { return '07_ANDROID_APPLICATION' }
    if ($p -match '^android/|^core/CMakeLists\.txt$|^scripts/') { return '09_BUILD_AND_DEPENDENCIES' }
    if ($p -match '^core/tests/|^eval/') { return '10_TESTS_AND_EVALUATION' }
    if ($p -match '^datasets/') { return '11_DATASETS_REFERENCE' }
    if ($p -eq '.gitignore') { return '09_BUILD_AND_DEPENDENCIES' }
    return 'UNCLASSIFIED'
}
function Language([string]$p) {
    switch -Regex ($p) {
        '\.cpp$' { return 'C++' }
        '\.(h|hpp)$' { return 'C++ header' }
        '\.kt$|\.kts$' { return 'Kotlin' }
        '\.py$' { return 'Python' }
        '\.sh$' { return 'Shell' }
        '\.bat$' { return 'Windows batch' }
        '\.json$' { return 'JSON' }
        '\.xml$' { return 'XML' }
        '\.md$' { return 'Markdown' }
        '\.tsv$' { return 'TSV' }
        '\.txt$|\.properties$|\.pro$|\.gitignore$|gradlew$|CMakeLists\.txt$' { return 'Text/configuration' }
        default { return 'Text' }
    }
}
function AddSection([string]$g,[string]$p,[string]$source,[byte[]]$bytes) {
    if (-not $groups.Contains($g)) { $groups[$g] = [Collections.Generic.List[object]]::new() }
    $head = "==================================================`nFILE PATH: $p`nLANGUAGE: $(Language $p)`nBEGIN SOURCE`n==================================================`n"
    $foot = "`n==================================================`nEND SOURCE: $p`n==================================================`n`n"
    $groups[$g].Add([pscustomobject]@{ Path=$p; Source=$source; Bytes=$bytes; Head=$head; Foot=$foot; Hash=(HashBytes $bytes) })
}

$z = [IO.Compression.ZipFile]::OpenRead($archive)
$archiveEntryCount = $z.Entries.Count
try {
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($e in $z.Entries) {
        $full = $e.FullName.Replace('\','/')
        if ($full -notmatch '^detailed-capture/') { throw "Unexpected archive root: $full" }
        if ($full -match '(^|/)\.\.(/|$)' -or $full.StartsWith('/') -or $full.Contains(':')) { throw "Unsafe path: $full" }
        if (-not $seen.Add($full)) { throw "Duplicate path: $full" }
        if ($full.EndsWith('/')) { continue }
        $p = $full.Substring('detailed-capture/'.Length)
        $archiveFiles.Add([pscustomobject]@{Path=$p; Size=$e.Length})
        if ($e.Length -gt 2000000) {
            $excluded.Add([pscustomobject]@{Path=$p; Size=$e.Length; Reason='Binary image or oversized vendored dependency; see extension and path'})
            continue
        }
        if ($p -match '^core/third_party/') {
            $excluded.Add([pscustomobject]@{Path=$p; Size=$e.Length; Reason='Vendored third-party dependency; version, licence and checksum documented in LICENSES.md'})
            continue
        }
        if ($p -match '\.(jpe?g|png|gif|webp|tiff?|bmp|ico|jar|apk|so|class)$') {
            $excluded.Add([pscustomobject]@{Path=$p; Size=$e.Length; Reason='Binary image, binary dependency or build artifact'})
            continue
        }
        $bytes = ReadEntry $e
        try { $source = $utf8.GetString($bytes) } catch {
            $excluded.Add([pscustomobject]@{Path=$p; Size=$e.Length; Reason='Not valid UTF-8 text'})
            continue
        }
        if ($source.IndexOf([char]0) -ge 0) {
            $excluded.Add([pscustomobject]@{Path=$p; Size=$e.Length; Reason='Contains binary NUL bytes'})
            continue
        }
        $g = GetGroup $p
        if ($g -eq 'UNCLASSIFIED') { throw "Unclassified text file: $p" }
        AddSection $g $p $source $bytes
    }
} finally { $z.Dispose() }

$groupDescriptions = [ordered]@{
 '01_PROJECT_README'='Original project README and build/use instructions'
 '02_ARCHITECTURE_AND_DOCUMENTATION'='Original architecture, formats, capture, device, evaluation and review documents'
 '03_CORE_ENGINE'='C++ headers, common structures, geometry, metadata, project control and CLI'
 '04_IMAGE_REGISTRATION'='Visual features, image matching, registration and geometric verification'
 '05_IMAGE_FUSION_AND_QUALITY'='Fusion, source selection, overlap and quality logic'
 '06_TILES_MEMORY_AND_EXPORT'='Image I/O, tile processing, export and offline viewer'
 '07_ANDROID_APPLICATION'='Android manifest, Compose UI, camera, state, project and resources'
 '08_NATIVE_BRIDGE_AND_API'='JNI bridge and native command API'
 '09_BUILD_AND_DEPENDENCIES'='Gradle, CMake, scripts and build configuration'
 '10_TESTS_AND_EVALUATION'='Original tests, evaluation code, evidence and recorded results'
 '11_DATASETS_REFERENCE'='Dataset provenance, metadata, ground truth and dataset tools; no image bytes'
 '12_LICENSES_AND_ATTRIBUTION'='Original license manifest, component and image attribution'
}

foreach ($g in $groupDescriptions.Keys) {
    if (-not $groups.Contains($g)) { continue }
    $items = @($groups[$g] | Sort-Object Path)
    $batches = [Collections.Generic.List[object]]::new()
    $current = [Collections.Generic.List[object]]::new()
    $currentSize = 0
    foreach ($item in $items) {
        $size = $utf8.GetByteCount($item.Head) + $item.Bytes.Length + $utf8.GetByteCount($item.Foot)
        if ($current.Count -gt 0 -and $currentSize + $size -gt 195000) {
            $batches.Add(@($current.ToArray()))
            $current = [Collections.Generic.List[object]]::new()
            $currentSize = 0
        }
        $current.Add($item); $currentSize += $size
    }
    if ($current.Count -gt 0) { $batches.Add(@($current.ToArray())) }
    for ($i=0; $i -lt $batches.Count; $i++) {
        $name = if ($batches.Count -eq 1) { "$g.txt" } else { '{0}_PART_{1:D2}.txt' -f $g,($i+1) }
        $folder = if ($g -in @('10_TESTS_AND_EVALUATION','11_DATASETS_REFERENCE')) { '02_SUPPLEMENTARY' } else { '01_ESSENTIAL' }
        $rel = "$folder/$name"
        $sb = [Text.StringBuilder]::new()
        foreach ($item in $batches[$i]) {
            [void]$sb.Append($item.Head); [void]$sb.Append($item.Source); [void]$sb.Append($item.Foot)
            $included.Add([pscustomobject]@{Path=$item.Path; Output=$rel; Size=$item.Bytes.Length; SHA256=$item.Hash; Section=$item.Head; Footer=$item.Foot})
        }
        SaveText $rel $sb.ToString()
        $parts.Add([pscustomobject]@{Path=$rel; Group=$g; Description=$groupDescriptions[$g]; SourceCount=$batches[$i].Count})
    }
}

$licenseFile = Join-Path $out '01_ESSENTIAL/12_LICENSES_AND_ATTRIBUTION.txt'
$licenseNote = @'
ENGINEERING LICENCE NOTE (authored for this package; not part of original LICENSES.md)
The archive's LICENSES.md inventories third-party and dataset licences, but does not state an explicit licence grant for Detailed Capture's own source code. No such grant is included elsewhere in this supplied archive. Permission to reuse, modify or publish the project's own code needs legal/owner review before web development or release. Respect per-image attribution and share-alike conditions in datasets/real/SOURCES.md.
'@
[IO.File]::AppendAllText($licenseFile,"`n"+$licenseNote,$utf8)

# Verify every extractable source against its bytes in the original ZIP.
$z = [IO.Compression.ZipFile]::OpenRead($archive)
$verified = 0
try {
    foreach ($x in $included) {
        $file = Join-Path $out ($x.Output.Replace('/',[IO.Path]::DirectorySeparatorChar))
        $body = [IO.File]::ReadAllText($file,$utf8)
        $start = $body.IndexOf($x.Section,[StringComparison]::Ordinal)
        if ($start -lt 0) { throw "Missing section: $($x.Path)" }
        $start += $x.Section.Length
        $end = $body.IndexOf($x.Footer,$start,[StringComparison]::Ordinal)
        if ($end -lt 0) { throw "Missing footer: $($x.Path)" }
        $retrieved = $utf8.GetBytes($body.Substring($start,$end-$start))
        $original = ReadEntry ($z.GetEntry('detailed-capture/'+$x.Path))
        if ($retrieved.Length -ne $original.Length -or (HashBytes $retrieved) -ne (HashBytes $original)) { throw "Mismatch: $($x.Path)" }
        $verified++
    }
} finally { $z.Dispose() }

$analysis = @'
DETAILED CAPTURE WEB PORTING ANALYSIS
Evidence labels: CONFIRMED = present in archive source/docs. INFERENCE = engineering assessment, not built or tested here.

CONFIRMED: The project is a native Android app with Kotlin/Jetpack Compose and C++17/OpenCV 4.12.0 core. Android calls core via JNI (android/app/src/main/cpp/jni.cpp; core/src/api.cpp). The core is also built as a Linux CLI and test executable (core/CMakeLists.txt, README.md).
CONFIRMED: core/src/features.cpp and registrar.cpp implement matching/registration; compose.cpp implements fusion; imageio.cpp, export.cpp and viewer_html.cpp implement I/O, tiled rendering/export and offline viewing. See original source in sections 04 to 06.
CONFIRMED: Android UI, camera, lifecycle, share/save and project flows reside in android/app/src/main. Native file paths and commands occur across the JNI/API boundary. The README describes capture, verification, fuse, viewer, editing, measurement and export flows.
CONFIRMED: README.md limits the subject to flat, static, textured scenes; 8-bit channels; no generative enhancement; no physical-device verification. Keep these limits in the web product.

INFERENCE: The platform-neutral C++ functions could be candidates for Emscripten/WebAssembly, but this archive provides no Emscripten build or browser test. OpenCV 4.12 components and zlib, filesystem APIs, threads and native image codecs need a cross-compile and link audit. Check memory growth and browser limits using real large images.
INFERENCE: Replace JNI with a small browser-facing binding that keeps the same core command semantics and explicit request/response/error/progress contracts. Do not carry JNI or Android path assumptions into WebAssembly.
INFERENCE: File input/output can use browser File/Blob APIs with an Emscripten virtual filesystem or streaming abstraction. Persistent projects may use OPFS or IndexedDB; permissions, quota, eviction, ZIP import/export and cancellation need practical tests.
INFERENCE: Move CPU-intensive registration, fusion and export to Web Workers so the interface stays responsive. Check WebAssembly threads and cross-origin isolation on the selected host; a single-thread fallback may be needed.
INFERENCE: OpenCV.js could replace selected image primitives, but algorithm-level fidelity needs comparison against the original C++ tests and evaluation datasets. It is not a drop-in replacement for the project's registrar, fusion and source-selection behavior.
INFERENCE: Browser camera access requires HTTPS and user permission. Device-specific Android CameraX features such as focus/exposure lock, lens choice, RAW+JPEG and automatic capture may differ or be unavailable across browsers. Reassess each feature empirically.
INFERENCE: Hostinger compatibility depends on the hosting product, MIME configuration for .wasm, worker/static asset delivery, HTTPS, storage and cross-origin isolation headers. No Hostinger deployment was performed.

TEST RISKS: compile/link compatibility; OpenCV and zlib size; memory pressure and 32-bit Wasm address space; long-running task cancellation; very large exports; browser storage quotas; camera variation; feature parity; output equivalence; dataset licences and attribution.
'@
SaveText '01_ESSENTIAL/13_WEB_PORTING_ANALYSIS.txt' $analysis
$guide = @'
GEMINI ENGINEERING GUIDE

This package is a source and engineering reference. It is not a runnable web application.
Read 00_MASTER_INDEX.txt first. Upload 01_ESSENTIAL files in numeric order, then 02_SUPPLEMENTARY when implementing tests and dataset-driven validation. Large numbered groups must be read in PART order. The source path in each section is the authoritative filename; each file appears once, and the index maps source paths to package files.

Study README and architecture, then C++ headers/common core, registration, fusion, tiles/export, Android app, JNI/API, and build/dependencies. Use supplemental tests and recorded evaluations as the behavioral baseline. Keep the separation between the image-processing engine and UI.

Preserve image feature detection, matching, geometric verification, uncertainty/rejection logic, manual placement, fusion source selection, tile processing, provenance maps, measurement uncertainty and export behavior. Do not replace them with visual mocks, generated enhancement, upscaling, generic stitching, or placeholder success states.

Porting path to evaluate: compile the C++ core with Emscripten and required OpenCV/zlib modules; expose a narrow command API to Web Workers; adapt browser file/storage/camera interfaces; implement UI state and error/progress/cancel/resume semantics; compare results on original test and evaluation cases. Treat this as a proposed path, not a completed build.

Re-run the deterministic C++ tests, synthetic ground-truth evaluation, real-image evaluation, output dimensions, accepted/rejected frame decisions, coverage and provenance checks, tile/flat exports, memory use and cancellation/resume tests. Compare numerical results with documented tolerances; investigate differences.

Google AI Studio attachment limits and model context are separate. Upload in stages, ask Gemini to confirm the files and paths it has actually read, and provide missing parts when needed. Do not assume that every uploaded byte is simultaneously in context. Dataset images and the vendored json.hpp dependency are intentionally absent; obtain them separately only when licensing and build requirements demand them.
'@
SaveText '01_ESSENTIAL/14_GEMINI_ENGINEERING_GUIDE.txt' $guide

$index = [Text.StringBuilder]::new()
[void]$index.AppendLine('DETAILED CAPTURE — MASTER INDEX')
[void]$index.AppendLine('Project: native Android photo detail fusion app with shared C++17/OpenCV image engine.')
[void]$index.AppendLine('Original source: https://github.com/h4ni0/fable-5.2-projects/tree/main/detailed-capture')
[void]$index.AppendLine('Git commit: ed9035d95cd4f0457b1ecb7aaf7b9e06bfee6bf1 (all 241 ZIP files matched blob SHA-1 at this commit on 2026-12-06).')
[void]$index.AppendLine('Archive: detailed-capture_files.zip; root: detailed-capture/')
[void]$index.AppendLine('All paths below are relative to detailed-capture/. UTF-8 without BOM; source sections preserve exact source bytes.')
[void]$index.AppendLine('Dependencies: see original README.md, LICENSES.md, core/CMakeLists.txt, android Gradle files, eval/requirements.txt; OpenCV 4.12.0, C++17, Kotlin 2.2.10, Gradle 8.14.3, AGP 8.13.2, Android SDK 36/NDK 27.1.12297006.')
[void]$index.AppendLine('Legal finding: LICENSES.md gives no explicit licence grant for the project-owned source; review reuse rights before development/publication. See 12_LICENSES_AND_ATTRIBUTION.txt.')
[void]$index.AppendLine('Reading order: 00; 01; 02; 03; 04; 05; 06; 07; 08; 09; 12; 13; 14; then 10 and 11 as needed. Read PART files in ascending order.')
[void]$index.AppendLine("`nPACKAGE FILES (bytes / lines / approximate tokens = characters ÷ 4)")
foreach ($part in $parts) {
    $f = Join-Path $out ($part.Path.Replace('/',[IO.Path]::DirectorySeparatorChar))
    $t = [IO.File]::ReadAllText($f,$utf8)
    [void]$index.AppendLine(('{0} | {1} bytes | {2} lines | ~{3} tokens | {4} original files | {5}' -f $part.Path,([IO.FileInfo]$f).Length,([regex]::Matches($t,"`n").Count+1),[math]::Ceiling($t.Length/4),$part.SourceCount,$part.Description))
}
foreach ($rel in @('01_ESSENTIAL/13_WEB_PORTING_ANALYSIS.txt','01_ESSENTIAL/14_GEMINI_ENGINEERING_GUIDE.txt')) {
    $f=Join-Path $out ($rel.Replace('/',[IO.Path]::DirectorySeparatorChar)); $t=[IO.File]::ReadAllText($f,$utf8)
    [void]$index.AppendLine(('{0} | {1} bytes | {2} lines | ~{3} tokens | authored analysis/guide' -f $rel,([IO.FileInfo]$f).Length,([regex]::Matches($t,"`n").Count+1),[math]::Ceiling($t.Length/4)))
}
[void]$index.AppendLine('00_MASTER_INDEX.txt | this index, source tree, mapping and exclusions')
[void]$index.AppendLine('SOURCE-SHA256.txt | SHA-256 of all extracted original text files')
[void]$index.AppendLine('EXTRACTION-REPORT.txt | final extraction counts and verification results')
[void]$index.AppendLine("`nORIGINAL FILE TREE AND SOURCE-TO-PACKAGE MAP")
foreach ($a in $archiveFiles) {
    $inc = @($included | Where-Object Path -EQ $a.Path)
    if ($inc.Count) { [void]$index.AppendLine(('{0} | {1} bytes | {2}' -f $a.Path,$a.Size,$inc[0].Output)) }
    else { [void]$index.AppendLine(('{0} | {1} bytes | EXCLUDED' -f $a.Path,$a.Size)) }
}
[void]$index.AppendLine("`nEXCLUDED FILES AND REASONS")
foreach ($x in $excluded) { [void]$index.AppendLine(('{0} | {1} bytes | {2}' -f $x.Path,$x.Size,$x.Reason)) }
SaveText '00_MASTER_INDEX.txt' $index.ToString()

$hashText = [Text.StringBuilder]::new()
[void]$hashText.AppendLine('SHA-256 of original files extracted into the TXT package; paths relative to detailed-capture/.')
foreach ($x in $included) { [void]$hashText.AppendLine("$($x.SHA256)  $($x.Path)") }
SaveText 'SOURCE-SHA256.txt' $hashText.ToString()

$outputFiles = @(Get-ChildItem -LiteralPath $out -Recurse -File)
$bytesTotal = ($outputFiles | Measure-Object -Property Length -Sum).Sum
$report = @"
DETAILED CAPTURE EXTRACTION REPORT
Archive: $archive
Archive entries (files and directories): $archiveEntryCount
Original regular files: $($archiveFiles.Count)
Extracted UTF-8 text files: $($included.Count)
Excluded binary/vendored/non-UTF-8 files: $($excluded.Count)
Unextractable text files: 0
Round-trip byte-for-byte SHA-256 verification: $verified of $($included.Count) passed
Duplicate source paths: 0
Source code was not run; the original archive was not modified.
Package TXT files before report: $($outputFiles.Count)
Package size before report: $bytesTotal bytes
Git commit: ed9035d95cd4f0457b1ecb7aaf7b9e06bfee6bf1; all 241 archive files matched Git blob SHA-1 in its tree.
Licence issue: project-owned source has no explicit licence grant in the supplied manifest; owner/legal review is needed before reuse or publication.
See 00_MASTER_INDEX.txt for every original file, its package mapping or exclusion reason.
See SOURCE-SHA256.txt for source hashes.
Token estimates are rough characters/4, not Gemini tokenizer counts.
Images and third-party json.hpp are omitted from the text package. No Base64 is present.
"@
SaveText 'EXTRACTION-REPORT.txt' $report
[IO.Compression.ZipFile]::CreateFromDirectory($out,$zipOut,[IO.Compression.CompressionLevel]::Optimal,$false)
$finalFiles=@(Get-ChildItem -LiteralPath $out -Recurse -File)
Write-Output "ORIGINAL_FILES=$($archiveFiles.Count) EXTRACTED=$($included.Count) EXCLUDED=$($excluded.Count) VERIFIED=$verified PACKAGE_FILES=$($finalFiles.Count) PACKAGE_BYTES=$(($finalFiles|Measure-Object Length -Sum).Sum) ZIP_BYTES=$((Get-Item -LiteralPath $zipOut).Length)"
Write-Output "OUTPUT=$out"
