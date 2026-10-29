# 待验收的自动测试模板

本目录不会被 Gitea 自动执行；没有向 `.gitea/workflows` 安装任何工作流。先建设隔离任务环境，再审阅以下模板。它们是能力验收起点，不代表已经跑通。

采用临时虚拟机或等效一次性隔离任务，每次任务结束销毁，不和平台数据库、备份或其他项目共享宿主机控制权限。不要把容器内测试当作完整隔离保证，也不要把 Docker socket 挂给用户任务。

执行镜像由团队自行制作、扫描和固定摘要，包含 Git、受支持的 Python/Node.js、CA 证书及必要工具。将镜像绑定到 runner 标签 `luojia-python-reviewed`、`luojia-node-reviewed`；标签只是选择器，必须核对实际 runner 配置确实指向已审核镜像与隔离环境。

模板直接取出 `github.sha` 对应的代码，不执行第三方 Action，因此无需伪造 checkout 的固定提交摘要。Gitea 使用兼容的 `github` 上下文，具体所选版本仍需真实验证。访问令牌来自每任务短期 token，不把管理员令牌或长期个人令牌写入模板。`http.extraHeader` 仅用于本次 Git 请求，不保存进仓库配置。任务日志不得打印令牌。

初始限制：总并发 2；单任务 15 分钟；任务 2 CPU / 4 GiB；产物保留 7 天。CPU/内存限制在 runner/虚拟机管理层设置，不能只依靠 YAML 的 timeout。网络策略禁止连接平台数据库与备份；依赖安装允许访问经审核的包镜像。拒绝未经审核的外部 PR 获得 secrets。

验收：同一任务清理后没有残留，项目甲无法读项目乙工作目录，无法连数据库/备份或获取宿主机控制权，短期 token 过期后失效，失败测试真实返回失败。全部通过后才由管理员复制模板到获准仓库 `.gitea/workflows/test.yml` 并启用 Actions。

参考：[Gitea Actions](https://docs.gitea.com/usage/actions/overview/)。
