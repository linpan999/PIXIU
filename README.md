# PIXIU 貔貅

管理现有资金与投资的小网页，和淘花一样是纯静态网页，可以装到手机主屏幕、离线使用。

- 数据只存在打开它的那台设备的浏览器里，不会上传到 GitHub 或任何地方。
- 换设备：旧设备「设置 → 导出备份」，新设备「导入备份」。
- 仓库里只有程序文件，所以仓库公开也不会泄露你的金额。

## 上线（GitHub Pages，和淘花一样）
1. 在 GitHub 新建仓库，例如 `PIXIU`（Public）。
2. 把这个文件夹里的全部文件上传到仓库根目录。
3. 仓库 Settings → Pages → Branch 选 `main`、`/ (root)`，保存。
4. 一两分钟后打开 https://linpan999.github.io/PIXIU/ ，iPhone 用 Safari「分享 → 添加到主屏幕」。

## 以后更新
改完文件后，把 sw.js 里的 VERSION 改一下，再上传全部文件。
