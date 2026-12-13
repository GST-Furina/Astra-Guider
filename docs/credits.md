# 素材署名

## 背景星图（首页 / 路线页远景）

- 来源：NASA Scientific Visualization Studio — **Deep Star Maps 2020**
- 页面：<https://svs.gsfc.nasa.gov/4851>
- 实际下载文件：`starmap_2020_4k.exr`（4096×2048，页面给出的 4K 版本），
  转码后为 `public/starmap-2020-2560.webp`（2560×1280，WebP，426,620 字节 ≈ 417 KB）
- 处理：EXR → PNG（ffmpeg），按 1/2.2 伽马提亮 ×0.85 的系数压暗，重采样到 2560×1280，
  cwebp/Pillow quality 82 导出 WebP。只做压暗与缩放，没有改画内容。

页面给出的署名原文（逐字照抄）：

> Please give credit for this item to:
> NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC. Constellation figures based on those developed for the IAU by Alan MacRobert of *Sky and Telescope* magazine (Roger Sinnott and Rick Fienberg).

Credit 行：`Credit: Gaia team/ESA`

页面上的使用条款链接：NASA `Reproduction Guidelines`（SVS 页面 “Reproduction Guidelines” 指向 NASA 官方媒体使用规范）；
Gaia/DPAC 的署名与引用要求见 <https://gea.esac.esa.int/archive/documentation/GDR2/Miscellaneous/sec_credit_and_citation_instructions/>。

界面里的致谢：「我的」页底部一行小字
`背景星图：NASA SVS · Deep Star Maps 2020（Gaia team/ESA）` /
`Background star map: NASA SVS · Deep Star Maps 2020 (Gaia team/ESA)`。
