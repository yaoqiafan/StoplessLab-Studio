<#
.SYNOPSIS
  StoplessLab Studio — 轻量云服务器媒体压缩脚本（基于 FFmpeg）
  一键将高清视频转换为适合 3M-5M 轻量服务器的静音循环预览片（MP4 < 1.5MB）+ WebP 封面图，直接输出到 public/media/。

.EXAMPLE
  .\scripts\compress-media.ps1 -InputVideo "f:\视频制作\MappingShift\demo.mp4" -Slug "mappingshift"
  # 输出：
  #   public/media/mappingshift-preview.mp4  (720p, 静音, 6秒循环, 超低体积)
  #   public/media/mappingshift-cover.webp   (1280px 宽, 高清 WebP 封面)
#>

param(
  [Parameter(Mandatory = $true)]
  [string]$InputVideo,

  [Parameter(Mandatory = $true)]
  [string]$Slug,

  [int]$StartSec = 0,
  [int]$DurationSec = 6,
  [int]$CoverAtSec = 1
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Error "未检测到 ffmpeg，请先安装（winget install Gyan.FFmpeg）后再运行。"
  exit 1
}

if (-not (Test-Path $InputVideo)) {
  Write-Error "找不到输入视频文件：$InputVideo"
  exit 1
}

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$OutDir = Join-Path $RepoRoot "public\media"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$PreviewMp4 = Join-Path $OutDir "$Slug-preview.mp4"
$CoverWebp = Join-Path $OutDir "$Slug-cover.webp"

Write-Host "==> [1/2] 正在压缩静音循环预览视频 -> $PreviewMp4" -ForegroundColor Cyan
ffmpeg -y -ss $StartSec -t $DurationSec -i $InputVideo `
  -an `
  -vf "scale='min(1280,iw)':-2:flags=lanczos,fps=30" `
  -c:v libx264 -preset slow -crf 27 -profile:v main -pix_fmt yuv420p `
  -movflags +faststart `
  $PreviewMp4

Write-Host "==> [2/2] 正在提取高清 WebP 封面图 -> $CoverWebp" -ForegroundColor Cyan
ffmpeg -y -ss $CoverAtSec -i $InputVideo `
  -vframes 1 `
  -vf "scale='min(1280,iw)':-2:flags=lanczos" `
  -c:v libwebp -quality 84 `
  $CoverWebp

$mp4Size = [math]::Round((Get-Item $PreviewMp4).Length / 1KB, 1)
$webpSize = [math]::Round((Get-Item $CoverWebp).Length / 1KB, 1)

Write-Host ""
Write-Host "✅ 处理完成！" -ForegroundColor Green
Write-Host "   预览视频: /media/$Slug-preview.mp4  ($mp4Size KB)"
Write-Host "   封面图片: /media/$Slug-cover.webp   ($webpSize KB)"
Write-Host ""
Write-Host "可直接粘贴到 src/data/site.ts 对应作品项中：" -ForegroundColor Yellow
Write-Host "   coverImage: '/media/$Slug-cover.webp',"
Write-Host "   videoUrl: '/media/$Slug-preview.mp4',"
