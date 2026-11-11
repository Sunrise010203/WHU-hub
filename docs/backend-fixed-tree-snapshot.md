# 固定提交上传清单契约（A交接F05，2026-11-11）

本项是上传目录请求放大修复，不是总计划中的Fork F05。客户端/服务器须同版部署：上传helper仍先调用旧tree解析ref，但完整清单改用以下接口，不能在新接口404时退回不完整清单或假成功。无新增写开关或UI入口，所有原有写权限/预算/回执机制不变。

## 只读接口

`GET /api/portal/v1/repos/:id/fixed-tree?commit=<完整40位hex提交SHA>`

只接受一个commit参数，不接受ref/path、重复参数或额外字段。分支名、短SHA及非法项目ID400；需当前已登录身份和仓库read权限。成功返回：

```json
{"commitSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","complete":true,"entries":[{"name":"src","path":"src","type":"dir","size":0},{"name":"main.ts","path":"src/main.ts","type":"file","size":32}]}
```

这是整个固定提交的相对路径清单，不是某个目录的子列表；无branches/ref，不含文件字节、OAuth凭据或内部readFile/readBytes函数。`TreeEntry.type` 保留file/dir/symlink/submodule，不把链接/子模块当普通文件。**complete只在真正成功时为true**；不提供complete:false的部分成功页。

旧 `/tree?ref=&path=` 及其branches字段完全保留，代码浏览器和版本选择器不改。上传 `readSnapshot` 每份基线仍做一次旧根树解析（因此仍枚举一次分支），随后用固定SHA获取完整清单；轻量工作流可能分别读取base与draft，两份快照即4个门户请求，不能宣称整次上传永远只有2次。

## 完整性、版本及授权

- Gitea adapter复用既有snapshot：在当前仓库读取精确commit，要求响应sha相同，再读取其tree SHA的recursive第1页（per_page=1000）。原生 `truncated === false`、安全整数total_count严格等于实际tree长度、条数<1000才给出内部complete标记；缺失/不一致/截断/到达上限全部422 `FIXED_TREE_INCOMPLETE`，不继续取一个“尽量多”的不完整列表。
- 共计目录、文件、链接及子模块必须 **<1000条**，999可成功，1000拒绝；保持原上传预算，不扩展到大仓库。客户端再次验证同SHA/complete/数组、重复路径和<1000，并保留文件数8、单文件48KiB、总文本192KiB及后续文件字节读取限制。
- 原生commit/tree/条目结构异常、路径/SHA/类型mode或size畸形、重复路径502，不允许不同提交替换请求版本。每个原生响应仍受已有4MiB解码上限约束，超限413。
- 每个fixed-tree HTTP请求开始/结束分别实时身份和仓库授权，snapshot自身再做一次repo授权：2次原生/user、3次repo、1次commit、1次tree，共7个GET。无跨请求权限缓存；没有100个独立目录请求后，全部目录由此次仓库权限覆盖，不伪称每目录还各发一遍授权GET。
- 返回前再次核对session对象/identity引用/id/login/有效期、repo ID、ownerID/login、名称、可见性和read/write/admin。途中失权404、会话失效401、元数据变化409，均不返回entries。只读者可读取清单，但这不授予提交权。
- 新内部 `ProjectSnapshot.complete?` 仅供此严格HTTP投影使用；旧消费者的truncated检查不被替代。Demo的快照补入隐含目录项和complete，避免丢失旧上传的“不能覆盖目录”识别；不将Demo当作真实Git证据。

## 性能证据与界限

100目录各1文件/300分支，每份基线5个合成协议样本：门户GET **101→2**，原生GET **1010→17**，分支分页 **606→6**；初始ref解析1次保持，repo101→4、user101→3、commit100→1、contents101→1、recursive tree0→1。17包含旧根树的10次GET和新快照7次GET。详见 [验证回执](evidence/2026-11-11-fixed-tree-snapshot.md) 及随Git报告。

此矩阵调用真实上传helper和应用路由，但native响应/OAuth为模拟，无注入延迟；计时不是实际网络/生产SLA。另有全新Gitea28.2.0真实OAuth双角色API验证及现有前端回归，两者不冒称完整上传→PR→合并→通知的真实联合验收。

固定提交内容不随分支前进而改变，但权限仍可变化。跨服务最终复核不是原子权限快照，仍有TOCTOU；已经下载的清单不能撤回。旧代码浏览器的按目录tree仍重复枚举分支，本轮只优化上传；未增加全局限流、生产容量结论或无限仓库遍历。F06通知覆盖、依赖告警和其它B职责继续保留。

## 复验

```powershell
node --import tsx --test server/fixed-tree.test.ts
node --import tsx scripts/benchmark-fixed-tree.ts <new-report.json>
$env:ISOLATED_GITEA_PORT='<unused-native-port>'
$env:ISOLATED_PORTAL_PORT='<unused-portal-port>'
node --import tsx scripts/verify-collaboration.ts --fixed-tree-portal
```

原生脚本只使用新虚构实例；完整服务/构建、主浏览器、课程必须依次运行并保护历史证据。部署时勿覆盖真实.env、数据库或重置旧服务，A/C独立签收另列。
