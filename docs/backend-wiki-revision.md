# Wiki 固定历史正文：原生 REST 路线 NO_GO

本次仅验证Gitea28.2.0原生REST能否按固定提交读取Wiki正文，**没有交付历史正文/恢复产品，不计完成能力**。当前页与有界提交历史既有交付不受影响。

全新虚构私库创建两版内容不同的Home，两个提交SHA不同。read成员用第一版SHA请求`/wiki/page/Home?ref=<oldSha>`仍200返回第二版SHA及当前正文；全零不存在SHA同样200返回第二版。Swagger当前页GET无ref参数，只观察到new、page、pages及revisions接口。真实撤权后404，探测前后仓库Git refs不变。

因此不能把当前页GET加ref当固定历史读取，不能用历史条目SHA配当前正文伪造版本，也不能据此实现恢复。未新增产品路由/开关，未放宽权限或读取真实Wiki。该结论**只限已测原生REST路线**，不证明所有Git或原生UI路线均不可能；替代路径仍需独立安全设计、固定版本与授权门禁，不能直接转发任意URL或导出私有Wiki。

原始证据来自`.runtime/phase2-isolated-1794487854513`，见[本批回执](evidence/2026-11-12-pull-search.md)及其原始目录中的`wiki-revision-native.json`。F13历史正文/恢复、完整名称/附件/重命名和独立Discussions等仍缺。
