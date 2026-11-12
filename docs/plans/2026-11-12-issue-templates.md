# Issue 模板只读实施记录

用户要求直接继续B开发、不再等待方案确认。沿用学校SSO排除、默认关闭、原四scope、不改真实配置/数据库/旧服务、不推送/合main/部署、仅本地提交的边界，串行实施、不委派。

1. 全新虚构实例核对原生Issue模板API/Swagger，准备Markdown、表单、空仓和私有仓库成员夹具；观察真实响应、分页/原生筛选、归档、禁用Issue和撤权。先明确原生契约，不自建YAML解析器或抓原生HTML。
2. 只实现原生可证明的模板只读投影；独立默认关闭开关、严格GET/HEAD无正文/未知query，当前仓库/Issue单元/身份/凭据/grant/会话守卫，两轮完整有界模板观察，不截断或把失败当空目录。没有模板管理、自动应用标签/负责人、自动建Issue或新UI。
3. 失败先行→最小实现→专项/全服务/build/tsc→源冻结→全新原生及双context真实四scope OAuth。206主浏览器后7课程严格串行，新输出独立保存后恢复561份历史证据，包含ops的源指纹与磁盘/index/HEAD核对。
4. 只有真实验证通过后累计31→32，按一个限定读取能力计，不将模板目录当完整表单/Issue生命周期/F08或全B完成；原生不支持或真实资源未验收的部分保留差距。

原生发现后冻结契约：`GET/HEAD /api/portal/v1/repos/:id/issue-templates`，独立`WEB_ISSUE_TEMPLATES_ENABLED=false`，无query/正文。两次完整有界原生目录观察，原生200/null或数组在当前授权下可表示空；其它状态/封套不能当空。最多50模板，每个Markdown正文32KiB、整个投影256KiB；name256/about2048/title1024/ref512/fileName1024字节，labels仅提示名最多100个/每个100字节，不解析/应用或自动关联。相对fileName只作文本投影、不据其另行读文件；重复/畸形/未知格式整页失败。Markdown返回content文本，表单format=form且content=null，明确只读摘要，不返回结构化body/assignees或假装已支持表单填写。complete仅指原生可识别目录投影。私库read与归档允许，当前Issue单元必须明确开启；两轮投影一致及最终仓库/默认分支/actor/token/grant/会话复核才返回。

复验发现通用JSON adapter将HTTP200空正文也归一为null，且先替换损坏UTF8。新增两种原始响应红测均实际错误返回200；仅本固定目录GET改用已有bounded bytes模式，先严格UTF8校验再完整JSON.parse。合法JSON null仍表示授权空目录，不修改通用adapter或扩大404例外。最终受测源以修复提交28bdde9为准，旧源成功/失败记录均保留。
