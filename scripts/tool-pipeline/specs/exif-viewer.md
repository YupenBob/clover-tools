# 图片 EXIF 查看与清除（exif-viewer）选题卡

## 用户与场景
发图前想知道照片带了什么信息（相机、时间、GPS），并一键去掉；现有图片工具不做 EXIF。

## 核心功能
1. 本机解析 JPEG 的 EXIF（TIFF IFD）：相机品牌/型号、镜头、拍摄时间、曝光/ISO、方向、GPS（若存在）。
2. 隐私提示：标明可定位的 GPS/设备信息；无 EXIF 时明确说明。
3. 移除 EXIF 并导出干净 JPEG（重编码或剥离 APP1 段），保持画面不变（可对比尺寸/预览）。
4. 支持 PNG/WebP 说明（提示不支持/无 EXIF）；非法文件给具体原因。
5. 5 语言、键盘、360px、深浅色；纯前端离线，不上传。

## 数据/文件/测试
`src/lib/exif.ts`（APP1/TIFF IFD 解析与剥离）；`src/scripts/exif-viewer.ts`；组件；5 薄路由；集成；单测（解析样本/无 EXIF/损坏/剥离后不再含 APP1/GPS 识别）；浏览器用例；docs/EXIF-VIEWER.md。SEO：exif 查看、删除 exif、照片 GPS 位置。
