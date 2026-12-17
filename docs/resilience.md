# 两根地线能不能扛住一次断线

在巡检小车上，H1 从主控板接到转接板，H2 再从转接板接到驱动板。驱动端 J30 的 2、6 针都接地。整机检查显示正常，但如果一根线芯开路，驱动端还和主控共地吗？

## 从一次断线开始

1. 启动 `node bin/boardlink.mjs serve --open`。在「整机检查」中选「驱动 V1 · 基准装配」。需要重读时先打开嘉立创 EDA 专业版，点「从专业版重读」。
2. 点「断线容错 · 逐芯与整束」。选起点 `CTRL/J10.2`、终点 `DRV/J30.2`，容许断芯数 1，容许拔束数 0。「整机电气」通过，「选定两点」未达到目标。点 H1:2 可看到失联后分别留在两边的针脚。
3. 换成「V1 · 九芯双回地」。主控和转接板使用另两份原生工程，H1 新增第 9 芯。再次断开 H1:2，剩余路径经 H1:9 和 H2:2。两条路径可以在转接板铜网处重新组合。
4. 改为容许拔束数 1 并重新检查。此时单芯目标仍满足，整束目标不满足。点 H1 或 H2 会看到失联，点 H3 仍连通。换成两个端点的 1 脚去看电源正线，第 9 芯没有改善这条路径。

![九芯方案断开 H1 第 2 芯后，回流可沿另一芯到达](evidence/resilience-survives.png)

|实际复核对象|基准八芯 H1|双回地九芯 H1|
|---|---|---|
|整机|4 板、3 束、19 芯|4 板、3 束、20 芯|
|主控地到驱动地最少断芯数|1|2|
|不共用线芯的路径|H1:2 → H2:2|H1:2 → H2:2 和 H1:9 → H2:6|
|单芯断开即失联|H1:2|无|
|整束拔除即失联|H1、H2|H1、H2|
|专业版 CLI 实读|[四份网表与分析](evidence/resilience-v1.json)|[四份网表与分析](evidence/resilience-redundant.json)|
|界面操作|[原装失联](evidence/resilience-before.png)|[整束拔除](evidence/resilience-cable-off.png)|

这里列出的是一组最短断开方案和一组不共芯路径。九芯版同时断 H2:2 和 H2:6 也能切断回地。线芯分开后，共用的插头和护套仍是共同故障来源。可参考 [FAA AC 43.13-1B 中关于冗余线束分离的布线讨论](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_43.13-1B_w-chg1.pdf#page=538)。这里仅借用失效情形，不涉及适航认证。

## 复现与验收

```sh
node bin/boardlink.mjs resilience v1 --from CTRL/J10.2 --to DRV/J30.2 --out reports/ground-v1
node bin/boardlink.mjs resilience redundant --from CTRL/J10.2 --to DRV/J30.2 --out reports/ground-v9
node bin/boardlink.mjs resilience reports/ground-v9/system.json --from CTRL/J10.2 --to DRV/J30.2 --bundles 1
node bin/boardlink.mjs resilience redundant --from CTRL/J10.1 --to DRV/J30.1 --cores 1
node scripts/verify-resilience.mjs
node --test test/resilience.test.mjs test/resilience-report.test.mjs
```

上面四条 `resilience` 命令的预期退出码依次为 2、0、2、2。默认 `--cores 1 --bundles 0`。两个数分别表示需要承受的任意断芯数和任意拔束数，分开测算，不叠加。0 只要求原装时可达。只要某项目标未满足或整机已有电气冲突，综合状态为冲突。原本就断路的两点不能通过；仅靠板内同网或固定插合就能连通的两点标为不适用，需另核对，退出码 3。

支持自有 `boardlink-system/1` 装配和[工程绑定清单](assembly.md)。对样例或含原生工程路径的绑定清单可加 `--native`。CLI 在工程副本中实读网表，每次使用新的输出目录。`system.json` 保留原始接线，`report.json` 记录目标、综合结论、路径、断开组合和查询来源，`outages.csv` 记录逐芯与逐束重放，`index.html` 用于浏览和打印。浏览器导出使用相同的分析与报表模块。

## 计算与核实

- 同一板卡内的同名非空网络、固定插合先收缩。不同板即使都叫 GND 也不自动合并。每条实际接通的线芯各占一条无向边，容量为 1。锁定线芯不能退针，但仍会断开。缺芯保持缺失，报告单独列出。
- 用增广路求整数最大流。在残量网络里允许取消此前的走法，最后才分解出互不共芯的路径。断开最少边数与这组路径数量一致，见 [Cornell 最大流最小割讲义](https://www.cs.cornell.edu/courses/cs6820/2019fa/handouts/maxflow-mincut.pdf)。再回到未收缩的针脚图，逐条只保留该路径的线芯进行连通重放，并验证移除断芯集合确实失联。
- 整束故障按线束编号同时去掉全部相关边。把整束做成一个导电节点会误连本来绝缘的线芯。程序每次找一条仍可通行的路径，任何可行断开组合必须命中这条路径上的至少一束，按这些线束逐个分支。默认最多展开 12,000 个不同状态。到达上限时保留上下界和已重放的断开组合，若目标落在无法判定的区间内，返回待确认。
- 独立校验脚本枚举五节点简单图的 1,024 种拓扑和三套分束规则，用 24,576 次顶点分区直接计算边界，3,072 组结果均一致。其中 450 组原本不通，272 组能承受一次断芯但无法承受一次整束失效。单元测试另对 120 组含平行边和自环的网络逐子集枚举。

## 不应推断的结论

判定只针对所选两点的拓扑可达性。整机其他网络、地电位偏移、载流、温升、板内断铜和插合接触失效需分别评估。两条不共芯的路径可以共享铜箔、接插件和固定连接，不能据此宣称安全等级。所有断线均在软件模型里模拟，未做实物带电拔插。
