# Liquid Glass Kit 0.1.0（保留的核心子集）

来源：用户提供的 `liquid-glass-kit-v0.1.0.zip`；审查见 `docs/reviews/liquid-glass-kit-review-20261112.md`。原 ZIP SHA-256：`399a9aea840299067f957ff3ff18a889b1afd99f45556aec07ce739942da9a7a`。

`glass.js`、`glass.d.ts`、`optics.js` 和 `LICENSE` 从已审查包原样保留。没有引入其 WebGL 场景、演示、React 通用封装或全局 CSS。集成适配在 `src/SelectionRefraction.ts` 与 `src/workspace-glass.css`，不改写核心，以便核对来源与回退。

该子集使用 MIT，见同目录 LICENSE。只对已验证的本机 Edge 157 开启小面积 SVG，其他来源／浏览器继续使用原有磨砂材质；支持语法不作为像素验证的替代。
