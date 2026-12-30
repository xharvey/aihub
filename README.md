# aihub

AI工坊 · 抖音小站互动内容合集（基于抖音小站CLI 分目录创作、校验与打包）。

## 互动内容目录

| 目录 | 互动内容 | 引擎 | 方向 | 简介 |
| --- | --- | --- | --- | --- |
| `neon-bartender/` | 霓虹调酒师：微醺实验 | Canvas 2D | 外竖里竖 | Feed 单击分层倒酒；详情页长按控量、拖拽摇匀、滑动切青柠、5 位夜客班次与 12 款特调图鉴 |
| `zen-slicer/` | 一刀切万物：解压切片局 | Canvas 2D | 外竖里竖 | Feed 单击落刀精准切分；详情页 10 关自由角度划线切割与旋转避障 |
| `sky-stack-3d/` | 重力叠叠塔：云端微缩城 | Three.js r160 | 外竖里竖 | Feed 单击 3D 精准落层与实时切边坠落；详情页拖拽环视 3D 视角、侧风功能层与 3 套建筑主题 |
| `antique-restorer/` | 古董修复局：一眼辨真伪 | Canvas 2D | 外竖里竖 | Feed 单击查验线索鉴伪；详情页滑动除尘、紫光验伪与金缮亲手修复 |
| `orbit-slingshot/` | 星轨弹射：引力逃逸 | Canvas 2D | 外竖里横 | Feed 竖屏单击切线脱轨弹射；详情页横屏 12 星系反向拖拽蓄力、引力轨迹预测与长按微推 |

## 本地校验与打包

使用 `douyin-interact-bridge-cli` 在各子目录执行校验、预览或打包：

```bash
douyin-interact-bridge-cli check neon-bartender --json
douyin-interact-bridge-cli pack neon-bartender --json
douyin-interact-bridge-cli preview neon-bartender --scene feed
```
