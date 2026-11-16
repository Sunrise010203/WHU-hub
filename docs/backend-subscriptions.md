# B 本人 Watch / Issue 订阅：原生门禁结果

日期：2026-11-06。**已批准的6接口方案为NO_GO，产品实现未开始。** 本文不是已上线API说明，不应据此接入前端。依据[设计](superpowers/specs/2026-11-06-subscriptions-design.md)与[实施计划](plans/2026-11-06-subscriptions-backend.md)。

## 真实阻断：HTTP200不等于保存了“忽略”

全新隔离Gitea28.2.0、现有产品scope、非所有者read成员实测：

```text
PUT /api/v1/repos/:owner/:repo/subscription
{"subscribed":false,"ignored":true}

写入响应200：subscribed=true, ignored=false
随后GET200：subscribed=true, ignored=false
```

当前原生仓库Watch PUT的Swagger没有声明请求体；实测它没有实现本方案需要的ignored写入，反而仍处于watching。不能把HTTP200转换成门户`{state:'ignored'}`，也不能通过门户缓存伪造第二套偏好。

该结论只阻断**当前API适配方案**，不是断言Gitea所有UI、内部模型或其它扩展均不可能支持忽略；那些路径本批未调查/未授权接入。

## 分项观察（不是产品验收）

| 项目 | 原生观察 | 结论 |
|---|---|---|
| 仓库Watch三态 | 关注PUT200；取消DELETE204；无关注GET404；ignored请求后仍true/false | NO_GO，缺少批准契约的ignored状态 |
| Issue本人订阅 | check GET200；首次PUT201、重复PUT200；首次DELETE201、重复DELETE200；回读匹配 | 原生GO，尚未实现门户接口 |
| 归档下个人偏好 | 只读成员仍可普通Watch/取消、Issue订阅/取消，Issue标题/正文/状态未变 | 原生GO，不包含失败的ignored能力 |
| 撤权 | 六种后续本人读/写请求均原生404 | 原生GO；不是门户OAuth验收 |

成员read=true、write=false、admin=false。成员操作前后所有者对应状态未变，未扩大OAuth scope；测试token仅属于本次新夹具虚构用户。

仓库无关注GET404与无权/不存在共用状态码，原生Swagger也明确这一点。本次由独立当前仓库read检查确认是“有权限但未关注”；不能把任意404当作产品`none`。现有适配器还隐藏原生403/404，若后续实施两态方案，需要专门设计安全的状态解码和最后授权复核。

Issue check的`subscribed:false, ignored:true`与`subscribed:true, ignored:false`均有真实观察；不据此承诺最终通知投递、提及或其它隐式订阅策略。

## 探测修正与最终验证

第一轮保留在`.runtime/phase2-isolated-1793960330355`：探测代码过度假定“无关注GET200”和“Issue取消200/204”，因此错误地把Issue及归档也标为NO_GO。这些是**探测预期错误**，不是原生产品缺陷。

依据该轮新实例的Swagger与实际回读修正后，从新实例`.runtime/phase2-isolated-1793960445828`重跑：完整执行4组观察，3组原生GO，Watch三态仍NO_GO。最终阻断不是状态码预期问题，而是ignored写后回读仍不匹配。

- 服务基线与最终回归均244/244，新服务接口/测试数为0。
- 辅助测试28/28：原21项＋新7项订阅探测断言测试。新测试明确拒绝“200但未保存忽略”、缺字段/错误类型/错误状态码，不能以断言测试通过当作功能通过。
- `npm run build`（含全部脚本的类型检查）通过。
- 完整24组集成本批NOT_RUN，真实门户订阅OAuth验收NOT_RUN，独立43项浏览器套件NOT_RUN。旧24组仍是上一批的验证，不冒充本批重跑；本批只新增快速原生分支，反向移除本批新增内容后原harness字节SHA256完全匹配。
- 18份历史JSON证据及186张历史截图保持不变；日志与报告保存到`E:/WHU-hub/review-20261106-b-subscriptions`。[本批证据](https://github.com/Sunrise010203/WHU-hub/blob/b1262b57c45cc518f685f649d392ae86552fe1af/docs/evidence/backend-subscriptions-20261106.json)记录计数、源码指纹与限制。

## 产品状态与后续选择

没有新增订阅路由、共享产品类型、开关或前端；没有修改实际`.env`、扩大scope、部署或提交。上一批元数据14接口和默认关闭边界不变。A/C评审、F10/B全量仍未完成。

可供下一次契约确认的选择：

1. **推荐：两态Watch（none/watching）＋Issue本人订阅。** 保留6条路由，但从仓库PUT允许值中删除ignored；另行明确404解码与拒绝未知/畸形状态。本项是契约变更，尚未批准，不能直接按本次批准实施。
2. 先仅交付Issue本人订阅3接口，其余保留差距；也是缩减本批范围，须确认。
3. 保留三态完整契约，等待原生扩展或另行批准的实现；不能靠扩大scope使忽略字段自动生效，也不能假定原生升级已经修复。
