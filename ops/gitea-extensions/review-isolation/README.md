# 独立本地原生审核扩展

这是2026-11-18获准的原生源码扩展，**不是现有实例补丁或生产发布**。完整实施要求见[清单](../../../docs/plans/2026-11-18-r01-native-review-extension.md)。学校SSO不在范围。

## 固定来源

- 上游：[go-gitea/gitea@829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1](https://github.com/go-gitea/gitea/commit/829b49c1ae96015e345f9d2a0eb1ea7acd5f31e1)，tree `1c8a1d3de82497469cfc20cc91bff947ae10cc8b`。
- 来源于现有二进制内嵌build metadata；已重建1397个Git tree对象并核对6366个文件blob。GitHub API报告签名valid，不冒称已独立验证发布二进制供应链。
- 本地源码在忽略的`.runtime/native-gitea-source/829b49c1ae96/`；导入基线`6b5abfce8e722329ceb1411e39f06158e8a95efd`是本地归档提交，**不是上游commit**。Windows Git属性会规范少数旧CRLF夹具，补丁不涉及这些夹具；原始字节证明以归档/源码树回执为准。
- 工具链是独立解包的Go1.27.4，官方archive SHA校验后使用；源码声明Go1.27、toolchain1.27.2。未改go.mod/go.sum、不安装系统服务；编译时只改当前子进程环境。

## 本批补丁边界

`0001-isolated-review-model.patch`只建立原生模型原语和迁移：新建独立已提交Review/Comment、不复用PENDING；保存`commit_bound`并在审核计数时排除非当前完整head的该类批准；原生事务回滚可撤销本次尚未提交的行。旧集合提交入口及旧审核语义保留。

**尚无新API或门户安全审核写入交付。** 当前模型测试不能替代原生服务权限/状态、此次完整行载荷、通知隔离、真实并发、源分支/内部PR ref及合并时最终锁定的来源head。审核计数预检不是Git/DB原子事务，仍须在真实合并消费链证明新head不能借旧审核通过。现有审核flag保持NO_GO，不能调用旧集合API后凭`commit_id`/本地锁假装使用本扩展。

`v358`是此固定源码的本地候选迁移号；未来若换源码必须重新审查迁移冲突与兼容，不能直接复制到升级实例。仅在新虚构数据库验证，不可连现有DB执行迁移，不向原生DB绕过模型写业务行。

## 复现模型测试

在精确上游源码的独立副本中检查后应用补丁（不要在现有运行组件目录操作）：

```powershell
git apply --check <本目录的绝对路径>/0001-isolated-review-model.patch
git apply <本目录的绝对路径>/0001-isolated-review-model.patch
go test -tags 'sqlite sqlite_unlock_notify' ./models/issues/ ./services/pull/ ./services/convert/ ./modelmigration/ ./modelmigration/v29/
make fmt
make lint-go
```

Go依赖默认proxy.golang.org在本机连接失败，保留原失败；本批改用当前子进程`GOPROXY=https://goproxy.cn`，仍保留go.sum及sumdb校验，未使用insecure/跳过TLS或`GOSUMDB=off`。代理选择不写入系统或项目配置。

构建产物只允许独立路径`.runtime/native-gitea-extensions/`，版本加本地后缀以防误认；不覆盖`.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe`。本批即使候选编译通过，也不表示已启动/验证原生服务或可开放产品审核。后续沿实施清单接原生服务/API和全新真实OAuth，不能将模型测试计为R01.2 VERIFIED或增加历史98/main74。
