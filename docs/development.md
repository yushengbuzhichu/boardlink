# 开发记录与可复核证据

本页记录遇到的问题、采取的改动和复验入口。时间与代码以 [Git 提交历史](https://github.com/yushengbuzhichu/boardlink/commits/main/) 为准。开发使用 Codex 辅助编程、构造用例与调试，嘉立创 EDA 专业版 CLI 执行原生工程读取和检查。软件运行时不调用模型。输出截图来自实际编辑器与本地应用。

## 先约定失败条件

[714437e](https://github.com/yushengbuzhichu/boardlink/commit/714437e) 先保存五项申报案例和三项补充验收点。核心问题是接错线后，能否精确指出哪一端的哪一针需要处理。测试不会按示例编号直接给出结果，编号只负责选择输入。

## 从真实网表确认字段

[1d357de](https://github.com/yushengbuzhichu/boardlink/commit/1d357de) 和 [6723939](https://github.com/yushengbuzhichu/boardlink/commit/6723939) 引入网表解析和原生读取。客户端 4.1.128 返回的 JLCEDA 2.0 网表将针脚放在每个器件的 pinInfoMap。按 pins 字段尝试读取会得到零个针脚。现在优先按真实字段取数，遇到空输入明确报错。选择器保留前导零、字符针号和未声明信息。

## 一次真实的 PCB 校验失败

首版样板已能完整导出原理图网表，逐针网络也一致，客户端却在 PCB DRC 中报告了一条 Import Changes 违规。保留的[首次检查](../examples/evidence/client/controller-before-alignment.json)可直接查看。比较两份网表发现，生成工具对同一器件分别写入了不同的器件标识、名称和通道属性，位号文字也落在焊盘附近。

[61ed14c](https://github.com/yushengbuzhichu/boardlink/commit/61ed14c) 统一了原理图和 PCB 对同一器件的引用，调整了网络文字和丝印位置。复验包括专业版严格格式验证、原理图检查、PCB 详细 DRC、重新导出网表和源文件哈希比较。[主控复测结果](../examples/evidence/client/controller-pcbCheck.json)为 0 条违规。四组接口样例在复验后逐针网络保持不变。

|改动前后看什么|验证方法|
|---|---|
|PCB 的器件引用和通道字段|运行 `git diff 6723939 61ed14c -- examples/eda/controller/pcb/PCB1.epcb2`|
|网表的针脚是否被改动|运行 `git diff 6723939 61ed14c -- examples/netlists`，应无差异|
|原始设计在读取期间是否发生变化|核对 [before 与 after](../examples/evidence/native/controller.proof.json) 中的逐文件 SHA-256|

## 从两端逐针核对扩展到整机

[d77d500](https://github.com/yushengbuzhichu/boardlink/commit/d77d500) 和 [1b35430](https://github.com/yushengbuzhichu/boardlink/commit/1b35430) 先实现双板校验、固定线束版本对比和可重复运行的报表。四芯接口足以隔离单条规则，但现场的转接板会把一处错误传播到其他板。

[361edc7](https://github.com/yushengbuzhichu/boardlink/commit/361edc7) 增加了带两条回地线、共享供电分支和两路 UART 的整机验证台。[0950c9b](https://github.com/yushengbuzhichu/boardlink/commit/0950c9b) 将板内同网针脚和实际线芯构成图，按最短路径展示证据，同时保留全部受影响的端点。驱动 V2 的六芯插头有 720 种排列，完整遍历得到两种可行方案，其中一种只需移动四个端子。锁住错位的 1 号端子后，120 种排列均不满足要求。

## 反例改变了测量方法

第一轮故障注入只比较网络连通分区。72 个变体中有三个仍然连通，包括互换两根地线，以及分别断掉其中一根。后两种违反了工程上要求双回线都接好的装配条件。现在同时报告网络分区与必接性，保留[独立预期](../examples/system/oracle.json)，并在[测试](../test/campaign.test.mjs)中逐项重放。最终 19 个断芯均检出，53 种互换中 52 种触发冲突，1 种地线互换在本模型中等效。此结果只描述该验证台定义的单点故障集合。

## 测得到通断，仍然分不清故障

[d7d9601](https://github.com/yushengbuzhichu/boardlink/commit/d7d9601) 将板端焊盘、线端触点和插合边分开建模。遮挡转接板后，19 个外露板端的 171 对通断数据只能将 126 种单故障假设分成 78 类。保持首轮读数，再选一个拆接状态，枚举 64 种配置才找到两种最少拆三端的方案。另用独立 BFS 和逐对通断向量验证了所有配置，见[可复算证书](../examples/system/isolation-certificate.json)。这是无源、无噪声模型的可分性结论，不代表实物故障检出率。

## 从告警回到专业版的实际图元

初次定位遇到两个问题。无界面会话偶尔在缩放后返回上一帧，另一次命令行把针号分隔点转义了两次，导致合法的 J21.1 也被拒绝。现在先获取一帧再读取实际画布，增加针号解析回归用例。定位时先校验网表，再从图元接口独立读取针脚和焊盘坐标，在专用副本上临时圈选，导出后撤销标记并关闭此次创建的会话。

[转接板 J21.1](evidence/hub-evidence.json) 的网络是 MAIN，驱动 V2 的 J30.1 则是 GND。[整机实读记录](evidence/native-system.json)包含两板及其余三份工程的设计摘要、原理图和 PCB 检查结果、故障路径与诊断重算。另有[双板逐芯复验](evidence/B03.json)。复验用 `node scripts/live-check.mjs reports/live-01`，输出目录须为新目录，保留工作副本供核查。

## 让网页使用同一套求解器和原生数据

引入本机工作台后，先在浏览器复测完整的求解和撤回，再测试原生链路。网页没有将示例编号映射到预存的结论。它从本机服务收到连接器网表后重新构图。界面明确区分离线存档、本次 CLI 实读和手工声明。

[浏览器离线复测](evidence/browser-workflows.json)覆盖 11 组操作，包含改版与更改锁定、传感器缺项、导出再导入、自选网表、原装盲区和变体重放。窄屏检查曾发现桌面连接图只能显示一半，因此增加了按线束排列的竖屏视图。页面宽度测试覆盖 360、390、768、1024 和 1280 像素。

[原生联动记录](evidence/browser-live.json)里一次浏览器流程执行了 10 次真实读取。先将公开的主控样板作为外部输入，再加载整机与基准的 5 份工程，另读 1 次驱动板以圈选 J30.1，最后实读双板 C04 的 3 份工程。每条记录都有网表和工程摘要，可见[整机结果](evidence/03-rig.png)、[原生定位](evidence/04-live-focus.png)、[候选](evidence/05-solve.png)、[复查结果](evidence/06-fixed.png)和[双板改版](evidence/07-native-pair.png)。

## 把误记当成可测试的输入

两组最少拆接方案都能区分全部假设，能否直接任选一组？普通固定表都要 71 次测量。加入一次读数误记后，分别要 184 次和 187 次。于是把固定表作为拆接代价相同后的下一层目标，工作台可以计算所有并列方案。

先用独立整数规划找基准，再将冗余约束消除、分量拆分和记忆化搜索做进本地程序。对重复测量允许的条件，两个求解器的八组上下界一致。[技术说明](measurement.md)列出精确适用条件、可复现命令和独立验算方式。固定表页面也复查了实际 CSV 导出与回读、指定行翻转以及不可拆解的歧义组。

## 从示例走向外部板卡

用自定义编号 CPU 和 MOTOR 从空白添加两块板，第一次浏览器复测期望通过，实际出现 [BUDGET_UNKNOWN](evidence/assembly-budget.png)。双板样例只核对了电压与方向，整机多了一项共享供电要求。保留原有待确认判定，改进页面上的未填项计数，补充两侧的电流声明后再重读两份工程，结果通过。将驱动板换为改版来源后，系统使两个变化针脚的旧声明失效。另用独立路径清单在四块板上复现原生读取、注入与诊断，见[验证数据](evidence/assembly-live.json)和[操作说明](assembly.md)。

## 封胶线束不能退针时怎么办

H2 第 1 芯锁定时，120 种剩余排列中没有一项通过。若整束灌封，换序只剩原装一种，仍有三项冲突。把约束移到另一个设计对象上，允许增加一块无源转接板，旧线缆的 B 端针号和锁定条件始终保持原值。

[三块验证板](../examples/adapters/README.md)的第一版布局出现 12 个悬空线端和两个离网格的连接器原点，布局检查为 74/100。改为端子之间的完整折线、对齐网格，重新核对原理图和 PCB，才进入选型。三块板各自的两项详细检查都通过，装到同一台小车上却有三种不同结论。只换串口的板保留了电源短路，四针板无法覆盖六个端子，最后只接受电源和串口同时换序的板。

选型时按旧线束 B 端的实际针号反求目标，不假定芯号和针号相同。插合对保留导通，和可移动线芯分开计数。复查结果为 5 板、3 束、19 芯、6 对固定插合。故障注入仍然只作用于 19 根线芯。见[八份工程实读核对](evidence/adapter-live.json)与[反例测试](../test/adapter.test.mjs)。

```sh
node bin/boardlink.mjs system sealed --solve H2
node bin/boardlink.mjs adapter sealed --harness H2 --use bridge-6 --native --out reports/adapter-live-01
node scripts/verify-adapter.mjs reports/adapter-live-01/report.json
```

第一条命令应以 2 退出。第二条命令调用专业版 CLI，在新目录写入完整报告。第三条重新计算离线结果，核对原装及插板后的完整网络、每块候选的逐针映射和所有原工程的摘要。原生检查不能代替实物验证。

## 在工作台里复核转接方向

从「V2 · H2 封胶不可改线」进入选型，点击「重读全部样板」。[浏览器测试](evidence/browser-adapter.json)记录了 15 次实际调用，包括 5 份整机与基准工程、3 份转接板、一次 [J52.2 图元回查](evidence/adapter-j52.png)、一次作为外部输入读取的原创样板，以及插入该样板后重读 5 块板。记录中的 `local-2` 是把同一份 `bridge-6` 从本地工程入口导入，便于验证方向确认和外部绑定。未使用第三方设计。

[选型页](evidence/adapter-selection.png)并排展示三种结果。插入第五块板后，早期逐束视图需要滚动才能找到目标插合对。后来给小型树状装配增加了[整幅连接图](evidence/adapter-overview.png)，保留[逐针跳转](evidence/adapter-wires.png)。遇到回路、并行连接、孤立节点或过密图形时仍逐端口展示，防止简图丢失一条关键连接。

## 端子选型、物理防呆与专业版复核

新增 `src/connectors.mjs` 后，端子不再是固定的 2.54 mm 排针。选择器按针数筛选系列，按实际节距与厂家推荐孔径计算焊盘，允许两端独立选择针 1 朝向。PH、XH、XA、VH 的压接件会根据 AWG 和绝缘外径联合筛选。通用排针和螺钉端子没有虚构压接范围。

[工作台](evidence/connector-selection.png)单独检查同线壳互插风险。早期的选型卡在 360 像素宽度下溢出，改成可收起的压接件区，复测 360–1536 像素宽度。换针数时保留尚未采用的输入，要求用户手动更换不支持该针数的系列。[操作与复现步骤](connectors.md)中列出了选型依据。

离线测试覆盖 2–16 芯、支持的端子组合、四种针 1 朝向和 12/28 mil 线宽，共 [13,840 组](evidence/connector-sweep.json)。PH→XH 八芯代表工程实际交给嘉立创 EDA 专业版读取，16 个焊盘的形状、双轴尺寸、坐标、孔径、层、孔壁金属化和网络都逐一比对，原理图和 PCB DRC 均为 0。证据保存在 [PCB](evidence/connector-ph-xh-pcb.png)、[原理图](evidence/connector-ph-xh-schematic.png) 和[焊盘记录](evidence/connector-ph-xh-pads.json)。

## 从同款插头风险到机械异键

先在专业版试验无针号、无网络的非金属化定位孔。观察到 PCB 网表仍有空号条目，若只按网表针数比较，会把它误判为多出一根导线。现在逐个核对原生焊盘，只有空号、空网、圆孔、无铜环、非金属化且记录唯一的空项才能排除。新生成工程还会核对孔相对针 1 的位置、直径、层、孔壁间距和孔到每层铜的余量。用同时篡改原理图与 PCB 两份内嵌封装的方式测试漏孔、镜像、错镀和错网，避免只比文件一致性。

加入 BNI、PSI 机械异键与带柱 XA 后，[26,344 组复算](evidence/keyed-sweep.json)包含 12,504 组带定位孔的样例，最小定位孔壁到铜为 16.4178 mil。每个针数按收录的系列和键位两两配对，覆盖四组朝向、12/28 mil 以及去重的正序、逆序和固定种子乱序。此项为几何验证，另有[三块原生实测板和复现命令](connectors.md#如何区分相邻的同针数插头)。

工作台从 BNI A/A 开始，点击建议后固定原输入，只把 J52 改成 B 键，保留两端 AWG 22、1.6 mm 绝缘外径和选定压接件。实际下载并核对 ZIP 和 SHA-256，重新作为本地转接板请求专业版读取，排除两个定位孔后 PCB 电气网表一致，插回装配后 0 冲突。浏览器另测 360、390、768、900、1024、1536 像素宽度。

## 九芯改版与断线重放

把 `control-9` 和 `hub-9` 的网表与板卡声明接入同一套装配流程。最初用普通版本比较重算时，旧线束保护拒绝了新增 H1 第 9 芯的输入。保留原有校验，改为分别重放两套装配的同一故障目标。原生四板命令和工作台均已读取九芯版本，其他工况继续保留各自的旧版对照。

[断线分析](resilience.md)把单芯与整束独立计算。单芯流量分解后再在未收缩的真实针脚图上重放。对整束按成组断开搜索，防止线束共用节点引入假路径。浏览器逐个测试原装失联、备用线芯、整束脱落、固定连通、初始开路、端点重复和已有电气冲突。九芯版导出的 JSON 与原生 CLI 重算的故障对象及通路相同，CSV 有 20 条单芯、3 条整束和 2 条断开组合记录。

一轮回归遇到浏览器拒绝操作系统选择的临时端口。按 [Fetch 标准的端口限制](https://fetch.spec.whatwg.org/#port-blocking)给随机端口增加重选，显式指定的受限端口会报错。用模拟端口分配器验证连续遇到禁用端口、恢复和多次失败的行为。

## 让立项时的承诺可重复验证

[38823a8](https://github.com/yushengbuzhichu/boardlink/commit/38823a8) 补齐了最初在包配置中预留的 `verify` 命令。先确认冲突案例的芯号、规则和非零退出码，再验证修正后真的通过。离线读取随包凭证，实读时用新工程副本重新比较摘要。故意指定不存在的客户端时，B03 中止，报告只承认已完成的前 8 项。已有目录会被拒绝，原报告的 SHA-256 不变。

两次完整运行均符合 16 项预期，第二次增加 C01 四行导出的核对、五份输入的明确标识和摘要，以及报告中止位置。检查了成功与中止报告在 360–1440 像素宽度下的显示。完整报告打印为一页 A4，链接可进入原生出板及两张画布。参见[验收记录](acceptance.md)。

## 给连通性结论加上负载条件

双回地的绕行路径存在，电流却要重新分配。[直流内核](https://github.com/yushengbuzhichu/boardlink/commit/92d17e4)用每个负载的独立贡献计算极值。另用 Python 有理数、支路方程和全部负载角点复算。240 张网络中共有 332 条支路的最大绝对电流出现在部分负载工作时。这说明只看全负载会漏报。

[绑定真实针号](https://github.com/yushengbuzhichu/boardlink/commit/ad19f9c)后发现，八芯版即使总电流余量为正，回流仍然可能造成欠压。[备料搜索](https://github.com/yushengbuzhichu/boardlink/commit/1646d28)增加了两端压接件过滤、原限流与锁定约束。用独立串并联公式遍历六根线芯的 64 个更换子集，对比不同储备要求和锁定状态。最少三根的结论只适用于给定候选与参数。

[命令行](https://github.com/yushengbuzhichu/boardlink/commit/a86b23b)与[工作台](https://github.com/yushengbuzhichu/boardlink/commit/2ce1439)分别读取独立的专业版工程副本。复核了四板网表摘要、原文件未变和会话关闭，网页导出的换线、正常和断芯结果与命令行一致。浏览器调试时发现参数表单有一处字符串嵌套错误，因此增加了所有工作台模块的语法与依赖检查。用五种页面状态、21 种窗口宽度核对显示，再用[两米阀组](../examples/field/valve.md)验证非样例板和字母针号。参见[工况、实读数据与未覆盖条件](power.md)。

## 从双端转接板到有源采集站

一对一布线要求每条路只有两个端点。采集板上的 V5、地、主干电源和多个分支无法满足这个假设。[多端布线](https://github.com/yushengbuzhichu/boardlink/commit/be0cc70)改为向已连接的树寻路。用独立的连续几何检查器复核分支、换层、间距和悬空端点。再用逐点遍历交叉检查 100 块异序板。实验比较了 54 种网络顺序，固化四种可重放的候选。三块板原基准顺序共 30 个过孔，选中组合共 19 个。

[三站生成器](https://github.com/yushengbuzhichu/boardlink/commit/e022bb6)把原理图和 PCB 独立序列化后，重新核对每个器件、孔位、走线和跨文档引用。首次中间站实读的两份网表已相符，但专业版返回 108 条 NETOBJECTONGRID 警告。定位到引线与符号的末端未共用栅格，修正坐标后重读，未关闭检查项。专业版画布还暴露了上沿安装孔与插座外形的干涉，调整板框、安装孔和螺钉避让，再复查工具空间和输入极性丝印。

[三份原生工程与设计边界](stations.md)包含 88 个器件、339 个电气焊盘。将 120 Ω 改为 1 kΩ 时，旧的网名仍然相同，新核对会标出器件变化。另做了错网络、过孔改径、金属化改变、安装孔偏移、遗漏丝印与丢失机械孔的负例。所有负例使用内存副本。

## 从单板 DRC 到干线返工

三份工程分开检查时，即使每份 DRC 都是 0，也看不见两段外接电缆上彼此抵消的反接。[按器件功能脚追踪](https://github.com/yushengbuzhichu/boardlink/commit/66296b3)后，末站与控制柜同向，中间站反向。把线序、封胶和物理双绞关系分别保留下来，[换针方案](https://github.com/yushengbuzhichu/boardlink/commit/0f9ca1c)再用 74,704,896 种小规模排列对照，不让软件靠修改绞对标签消除问题。

[测阻模型](https://github.com/yushengbuzhichu/boardlink/commit/be4589d)最初按各站独立范围筛选。用 61.24 Ω 与 63.05 Ω 构造反例时，两端分别可行，却不能对应同一组实物阻值。[联合复核](https://github.com/yushengbuzhichu/boardlink/commit/f8c881e)增加了共有参数、可行见证与预算耗尽后的未决状态。另用完整双导线电路的有理数方程逐项比对。

[原生定位](https://github.com/yushengbuzhichu/boardlink/commit/9d61342)调试时，编辑器称区域缩放已执行，返回的截图却仍与整板视图相同。改成选中真实器件并缩放，确认目标焊盘在新视口之内，再释放选中状态、标记目标并读回画布。重新测试 U2.6 和 J30.1。随后在[工作台](https://github.com/yushengbuzhichu/boardlink/commit/ff7980a)中分别读取三份独立副本，记录[实际视口、哈希与六项 DRC](evidence/field-live.json)。

[回填与复测](https://github.com/yushengbuzhichu/boardlink/commit/20131d1)修正了复测时丢失原装视图的问题。浏览器测试覆盖返工、撤销、读数矛盾、错表拒收、恢复原装读数、导出及验收工单暂停，另以 26 种宽度复核四个页面状态。详见[七种工况的复现步骤与边界](rs485.md)。

## 同一组接插件在不同工位上的风险

分站安装时，主站和中间站相隔 18 m。拆下来检修，两个 B 键却会放在一起。之前的 J51/J52 两端推荐无法表达跨板可达关系，也不能说明三种键是否够用。[多座求解器](https://github.com/yushengbuzhichu/boardlink/commit/5b66b27)逐对计风险，分别锁定板座和线端。用独立穷举比较 1,400 组小图，含 283 组并列最优。四只全互达时，不能只展示一个换件较少、仍然可以误插的方案就宣布通过。

[误插重放](https://github.com/yushengbuzhichu/boardlink/commit/8b24996)分别处理一端悬空和双向互换。共地面板的反例中，只挪了阀线，短路回路却经过编码器线束。导出错误装配，再交给整机命令独立计算，核对两条线芯和四个针脚。改变 PCB 朝向不能反转线壳的腔位表。

[原生换键](https://github.com/yushengbuzhichu/boardlink/commit/c56a8d0)同时检查插座、配套线壳、封装和丝印，要求整板几何不变。[命令行改版](https://github.com/yushengbuzhichu/boardlink/commit/2586509)回插整机时再核对供电与测阻。将新选型套在旧网表上会因 J2 料号不符被拒绝。

[工作台联动](https://github.com/yushengbuzhichu/boardlink/commit/4c7f610)初测发现 1501 像素宽时导航超出 14 像素。调整样式后，在 33 个宽度复测 9 种界面，再跑原有三站与整机操作。下载的 ZIP 共 45 个文件，经解压核对路径、摘要和目标料号后，使用内含的绑定清单与选型重新计算。再从 EDA 联动页重读改版中间站，核对 [29 个器件、两项 DRC 和重开摘要](evidence/keying-live.json)。[操作说明与复现命令](keying.md)区分真实工程回读、装配声明和未做的实物验证。

## 复核开发轨迹

```sh
git log --reverse --format="%h %aI %s"
git show --stat 61ed14c
node --test test/netlist.test.mjs test/system.test.mjs test/campaign.test.mjs
```

没有为早期开发补拍成实时录像。视频中的历史页面和失败记录属于开发回顾，实际操作章节从运行中的应用录制。
