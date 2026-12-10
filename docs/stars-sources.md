# 星表数据来源（第四步）

## 取数方法

- 服务：SIMBAD 哈佛镜像 `https://simbad.harvard.edu/simbad/sim-tap/sync`（ADQL）与
  `https://simbad.harvard.edu/simbad/sim-id?Ident=<标识符>&output.format=ASCII`（单星 ASCII）。
- 为什么用镜像：`simbad.cds.unistra.fr`、`simbad.u-strasbg.fr`、`tapvizier.cds.unistra.fr` 三个 CDS 站点
  在本机网络下均只返回 CDS 的 "Page unavailable" 页，取不到数据。
- 字段：`raDeg`/`decDeg` 为 ICRS J2000 十进制度；`distanceLy = 3.261563777 × 1000 / plx(mas)`，
  视差取 SIMBAD 的 `plx_value`；`source` 逐星记录查询网址。
- 每颗星的距离都由视差换算，再用三维坐标复核多跳结果（见下），不是凭记忆填写。

## 星表（26 条：太阳 + 25 颗 20 光年内的恒星）

| id | 中文名 | 英文名 | 赤经(°) | 赤纬(°) | 距离(ly) | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| sun | 太阳 | Sun | 0.0000 | 0.0000 | 0.000 | 太阳系原点（无 SIMBAD 条目，坐标定义为 0,0,0） |
| alfcent | 南门二 | Alpha Centauri | 219.9021 | -60.8340 | 4.344 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+alf+Cen |
| proxima | 比邻星 | Proxima Centauri | 217.4289 | -62.6795 | 4.246 | https://simbad.harvard.edu/simbad/sim-id?Ident=NAME+Proxima+Centauri |
| barnard | 巴纳德星 | Barnard's Star | 269.4521 | 4.6934 | 5.963 | https://simbad.harvard.edu/simbad/sim-id?Ident=NAME+Barnard%27s+Star |
| wolf359 | 沃夫359 | Wolf 359 | 164.1205 | 7.0147 | 7.856 | https://simbad.harvard.edu/simbad/sim-id?Ident=Wolf+359 |
| lalande | 拉朗德21185 | Lalande 21185 | 165.8341 | 35.9699 | 8.304 | https://simbad.harvard.edu/simbad/sim-id?Ident=Lalande+21185 |
| sirius | 天狼星 | Sirius | 101.2872 | -16.7161 | 8.601 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+alf+CMa |
| uvcet | 吕坦726-8 | Luyten 726-8 (UV Ceti) | 24.7568 | -17.9503 | 8.724 | https://simbad.harvard.edu/simbad/sim-id?Ident=UV+Ceti |
| ross154 | 罗斯154 | Ross 154 | 282.4557 | -23.8362 | 9.706 | https://simbad.harvard.edu/simbad/sim-id?Ident=Ross+154 |
| ross248 | 罗斯248 | Ross 248 | 355.4793 | 44.1775 | 10.306 | https://simbad.harvard.edu/simbad/sim-id?Ident=Ross+248 |
| epseri | 天苑四 | Epsilon Eridani | 53.2327 | -9.4583 | 10.502 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+eps+Eri |
| ross128 | 罗斯128 | Ross 128 | 176.9350 | 0.8046 | 11.007 | https://simbad.harvard.edu/simbad/sim-id?Ident=Ross+128 |
| ezaqr | 宝瓶座EZ | EZ Aquarii | 339.6399 | -15.2999 | 11.109 | https://simbad.harvard.edu/simbad/sim-id?Ident=EZ+Aquarii |
| gj725a | 斯特鲁维2398 | Struve 2398 (GJ 725 A) | 280.6946 | 59.6304 | 11.491 | https://simbad.harvard.edu/simbad/sim-id?Ident=GJ+725+A |
| 61cyg | 天鹅座61 | 61 Cygni A | 316.7247 | 38.7494 | 11.404 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+61+Cyg+A |
| procyon | 南河三 | Procyon | 114.8255 | 5.2250 | 11.462 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+alf+CMi |
| groomb | 格鲁姆布里奇34 | Groombridge 34 | 4.5954 | 44.0230 | 11.619 | https://simbad.harvard.edu/simbad/sim-id?Ident=Groombridge+34 |
| epsind | 印第安座ε | Epsilon Indi | 330.8402 | -56.7860 | 11.867 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+eps+Ind |
| taucet | 天仓五 | Tau Ceti | 26.0170 | -15.9375 | 11.912 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+tau+Cet |
| gj1061 | 格利泽1061 | Gliese 1061 | 53.9987 | -44.5127 | 11.984 | https://simbad.harvard.edu/simbad/sim-id?Ident=GJ+1061 |
| yzcet | 鲸鱼座YZ | YZ Ceti | 18.1277 | -16.9990 | 12.122 | https://simbad.harvard.edu/simbad/sim-id?Ident=YZ+Ceti |
| luytens | 吕坦星 | Luyten's Star | 111.8521 | 5.2258 | 12.348 | https://simbad.harvard.edu/simbad/sim-id?Ident=NAME+Luyten%27s+Star |
| teegarden | 蒂加登星 | Teegarden's Star | 43.2537 | 16.8813 | 12.497 | https://simbad.harvard.edu/simbad/sim-id?Ident=NAME+Teegarden%27s+Star |
| kapteyn | 卡普坦星 | Kapteyn's Star | 77.9191 | -45.0184 | 12.831 | https://simbad.harvard.edu/simbad/sim-id?Ident=NAME+Kapteyn%27s+Star |
| altair | 牛郎星 | Altair | 297.6958 | 8.8683 | 16.730 | https://simbad.harvard.edu/simbad/sim-id?Ident=%2A+alf+Aql |
| omi02eri | 波江座40 | 40 Eridani | 63.8180 | -7.6529 | 16.340 | https://simbad.harvard.edu/simbad/sim-id?Ident=omi02+Eri |

## 标识符对照（SIMBAD 不认常用名的三颗）

| 目标 | 常用名 | SIMBAD 可用标识符 |
| --- | --- | --- |
| Struve 2398 / 格利泽 725 | Struve 2398 | `GJ 725 A` |
| Luyten 726-8 / 鲸鱼座 UV | Luyten 726-8 | `UV Ceti` |
| 波江座 40 | 40 Eridani | `omi02 Eri` |

## 数值交叉核对

用独立来源（Wikipedia REST summary，2026-12-08 取）抽查：

| 恒星 | 本表 | 外部来源 |
| --- | --- | --- |
| 天狼星 Sirius | 8.601 ly | 8.6 ly |
| 南河三 Procyon | 11.462 ly | 11.46 ly |
| 比邻星 Proxima Centauri | 4.246 ly | 4.25 ly |
| 巴纳德星 Barnard's Star | 5.963 ly | 5.96 ly |
| 天仓五 Tau Ceti | 11.912 ly | 12 ly |
| 南门二 Alpha Centauri | 4.344 ly | 4.2465–4.37 ly |

**已知偏差**：南门二用镜像站视差 750.81 mas 算出 4.344 ly，主流文献为 4.2465–4.37 ly；
差额来自视差取值不同（Gaia DR3 的 754.81 mas 与更早的加权值），量级 0.03–0.1 ly，
不改变任何航线判定，作为遗留问题列出。

## 三维距离复核（确认坐标转换没写错）

- 太阳 → 天狼星 8.601 ly；天狼星 → 南河三 5.262 ly；太阳 → 南河三 11.462 ly
  （天狼星不在两者连线上，所以 8.601 + 5.262 大于 11.462）
- 南门二 → 比邻星 0.191 ly（比邻星确实是南门二三合星的近邻）
- 太阳 → 牛郎星 16.730 ly；牛郎星最近的邻星是天津增廿九（61 Cyg）9.76 ly
  → 单段航程半径 9 ly、且不借虫洞时牛郎星不可达，测试里用它验证「无路返回 null」；
  打开虫洞可一段直达。

## 没查到的

无。25 颗星全部取到 SIMBAD 记录（其中三条只是换了标识符写法）。
曾被考虑、最终没收录的：Lacaille 9352、DX Cancri、Gliese 876 —— 为了把数量控制在「太阳 + 约 25 颗」，
属于主动舍弃，不是查不到。
