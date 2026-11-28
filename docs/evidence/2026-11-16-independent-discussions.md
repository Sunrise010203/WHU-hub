# 独立 Discussions 基础验证回执（2026-11-16）

- 基线dbdbdc6，计划f067b4d；最终受测源码 **eea20d271f84d5b257daf5b8a984e14841983a5f**，后续仅文档/归档变更。
- [契约](../backend-independent-discussions.md) / [计划](../plans/2026-11-16-independent-discussions.md) / [摘要](discussions-foundation-20261116/summary.json) / [真实运行映射](discussions-foundation-20261116/runs.json) / [SHA256](discussions-foundation-20261116/SHA256SUMS)。
- 47新增专项、520/520相关、2530/2530全服务、tsc/build、旧工作台4/4。769源码/3494历史证据逐字保全，根browser旧报告恢复；不是全站全套浏览器/课程或非作者验收。
- 同一源码串行原生4、新真实OAuth8、旧逐项batch-plan9/Projects字段9/Unicode Wiki7均completed=true；OAuth期间不重建dist。首次探测与失败不是冻结后的最终验收。

## 真正独立的业务证据

安装二进制28.2.0无独立discussion/category/answer公开schema、Repository字段及受测四条路由；真实read仓库权限可独立于Issue/PR单元，真实撤权404。不是凭一条404或普通Issue替名推断。

真实新私仓保留原3个Issue/1个PR/refs后关闭原生Issue/PR单元。精确原四scope双身份OAuth：owner/admin显式开启仓库讨论及创建question/announcement分类；实际read非admin成员发独立UUID问题、Unicode CRLF正文、顶层/二层回复，问题作者采纳/取消/重新采纳真实回答。read不能开启空间、管理分类或发公告；实际write晋升后可发公告，再降级read。其它问题及嵌套答案不能被采纳。分类归档只读并可恢复，关闭空间隐藏而不抹掉数据；归档仓库读可用写拒绝。

并发同revision两次HTTP创建只有一成功、另一409；两个SQL连接旧revision同样冲突。提交后在第三次原生仓库检查**之前**用fixture真实移除成员，再实际GET404：门户503 DISCUSSIONS_WRITE_UNCERTAIN且只error；owner独立回读确认一个已提交回复、revision+1及采纳关系保留，不重试/补偿。另一次最终读取阶段真实撤权404，不返回已加载私有正文。fixture恢复成员只是下一场景隔离，不是产品自动恢复。

退出/CSRF/Origin/HEAD、重启和全局flag-off均验；正常关闭门户全部讨论连接后复制离线备份，再恢复至新专用路径并OAuth回读。原生Issue/PR身份、内容/绑定与所有refs保留；最终SQL为1space/2categories/3topics/5replies/1answer，foreign_key_check无错。新OAuth记录365次原生API请求，**产品原生写0**（fixture提供者、OAuth登录token交换及全部网页HTTP不在此计数内），18条ID-only审计事件，无标题正文/token/email。

## 保留失败及修正

1. 初始3条产品测试缺路由404，记录真正RED，不声称下游断言已执行。
2. 核心3运行绿后TypeScript发现组合archive|restore判别联合未窄化，拆分相同结构变体后类型通过。
3. 扩展29/31失败仅Windows test.after清理先于SQLite close，导致EPERM；调整注册顺序先关连接再删测试自有目录，原业务断言未放宽。
4. 首次真实OAuth502：原生created_at实际带+08:00，初版Z-only校验过窄。补同瞬间正/负offset、毫秒及非法日历/offset测试，严格RFC3339检查后统一UTC；不回退数字ID/当前时间或放过非法日期。二次及最终冻结OAuth均通过。
5. Demo测试误用不存在的sunrise账号400，改测试为既有lin后验证产品422；不是放松Demo守卫。
6. 最初生产路径负测试在失败前经过既有app初始化，继承校园默认库路径；观察其mtime仍为2026-11-11、没有执行校园业务命令，后续全部显式memory隔离。没有事前旧库字节基线，不作未曾打开/完整字节证明的过度声明。

## 边界、计数与移交

83→84只计一个独立基础闭环，不按6表/9路由/动作数计。新增独立SQLite schema1，六张规范化表，origin/仓库创建绑定；无新依赖/scope/UI/worker/产品原生写。当前只有不可编辑内容；作者编辑/历史、置顶/锁定/关闭/隐藏/移动/搜索/订阅/可靠通知、完整治理/UI及Wiki其它缺口仍未完成，不能称完整F13或全B。

SQL关系原子不与原生撤权或独立审计库形成跨库原子，原生观察后的窗口/ABA仍在；同URL重装恰好同ID/创建时间不可识别。没有可靠审计投递/自动幂等/全局限流/整体deadline/生产容量签收。新库尚未自动纳入managed-backup，需C明确备份及私有ACL；离线恢复实测不等于生产备份体系验收。

默认关闭，仅本地提交，无push/main/部署/启用。8个本批隔离实例的Gitea进程和4480/4580/4180监听核验关闭，不强停旧进程/服务。归档不含实际env/ini/数据库/密码/session header，文本扫描不是普遍秘密证明。A/C非作者、UI、运维与生产PENDING，学校SSO排除，长期B goal保持active。
