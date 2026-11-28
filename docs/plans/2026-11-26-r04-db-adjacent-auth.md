# R04 当前候选相邻业务鉴权链

承接`180840d`与已批准R04 A10，不更换ec26962/47补丁/b421a17f binary/static、不扩大原四scope，不执行项目代码。只在新ignored `.runtime/r04-db-adjacent-auth-20261126`建新库及普通双账号，沿用真实原生OAuth和双门户共享目录；不改旧冻结制品。

1. 核对27旧索引2566制品及1097产品源；建立独立原生4870、门户4871/4872。开启本批既有Projects读写、原生Issue正文、文件写和组织只读开关，组织写保持关闭。→ clean源码、binary/static一致；两个非admin、原四scope。
2. 本人真实创建私仓、Issue/原生正文CAS、文本分支提交和固定SHA PR、Project创建/更新/看板；原生Web建本人组织，原四scope读取非空组织及Owners团队。→ 独立原生读回、错误CSRF/旧revision/他人拒绝；同事授权、降权/移除后旧cookie重新鉴权，不派发被拒绝写入。
3. 双门户同主体登录；门户跨实例撤销与原生指定grant撤销后，Projects/Issue/PR/文件/组织保护读取和有效正文写入均拒绝，控制账号/原生登录不变；真实重启后旧cookie不收养、新OAuth读回业务不变。→ 业务状态快照、最小审计、相关完整服务门禁；凭据扫描/旧制品保全、自建实例停止后冻结SHA索引。

若发现产品缺陷，先保存有效失败，再按本范围最小修复并重跑受影响门禁；不盲重放已成功业务写入。纯验证器错误单独保留和修正，不能算产品RED或抹掉失败。

本批不签全Projects/R02.4、组织治理/R04.2、实体SSH/硬件WebAuthn、所有provider/driver、A8或独立A/C验收。完整阶段验收前不推main，生产另需批准；全B45项仍12 VERIFIED / 2 IN_PROGRESS / 31 TODO，goal active。

本批1–3实际完成，见[证据及保留的验证器失败](../evidence/2026-11-26-r04-db-adjacent-auth.md)：当前权限变更、跨实例门户/原生grant撤销、三进程重启和精确业务/refs读回通过；7完整相关文件107通过。初始401/403预期及无正文JSON DELETE错误分别保留，只读核对后继续，没有重放已成功写入。继续A5–A8逐条核定及A11/A12剩余，不因此改R04.1为VERIFIED。
