# 成品线库存比对

当两块板的目标接法已经通过 connect，可以把多根已有成品线放入一个 boardlink-cable-stock/1 档案，再由 CLI 逐根比较。程序按物理孔号比较线序，不按网络名称猜测。

运行 reuse drive --stock examples/stock/drive-stock.json --out reports/drive-stock。

报告会区分这些路径。direct 表示映射和已声明插合条件一致。direct-review 表示电气映射一致，但两端插合仍待核配。repin 只在档案声明可退针且没有封胶时出现。bridge 表示保留原线，在出口生成换序转接板。unusable 表示缺少目标所需线芯，程序不会用转接板伪造断芯。

库存档案中的 source: demo 只表示模拟档案。无论来源如何，长度、键位、锁扣、压接、接触电阻、绝缘、温升和载流都需要按实物或厂家资料复核。库存比对不会代替成品线全孔验收。

![工作台导入库存并选择成品线](evidence/stock-ui-live.png)
