# 接口测试板

这四个嘉立创 EDA 专业版目录工程是为板间通设计的可编辑接口样板。将完整目录保存在一起，从各自的 .eprj3 索引打开。每一版都把排线口 J 的四个针脚连到可核对的 TP1 测试点，在双层 PCB 上用四条独立顶层走线实现相同的网络。它们用于还原主控、驱动和传感器之间的**接口**，不含工作中的 MCU、电机驱动器或稳压电路。

|工程|排线口|1|2|3|4|
|---|---|---|---|---|---|
|controller|J1|5V_OUT|MCU_TX|MCU_RX|GND|
|driver-v1|J2|VIN|DRV_RX|DRV_TX|GND|
|driver-v2|J2|DRV_RX|VIN|DRV_TX|GND|
|sensor|J3|VIN|SEN_RX|SEN_TX|GND|

- 原理图和 PCB 坐标、四组接口和网络由本项目定义，借助嘉立创官方 [easyeda-eprj3-skill](https://github.com/easyeda/easyeda-eprj3-skill/tree/93c2598e19ca433f833a32ad727aaaf3543c37ac) 生成。图页使用项目自制标题栏。库内编号为生成的工程标识。
- 只检查逐针拓扑。生成工具提示 GND 或 VIN 使用具名导线而非电源旗标，板上没有地平面。这里只保留四条独立测试通路。未做电流、信号完整性、机械防呆、实物和量产验证。
- 重新导出请在仓库根目录执行 `node scripts/export-fixtures.mjs`。需要正在运行的桌面版。脚本逐一复制工程，在专用会话内导出 JLCEDA 原理图网表，核对完原文件哈希后保留结果和副本。输出使用全新目录，避免覆盖已有证据。
- 导出的演示网表仅保留格式版本、位号及原始 pinInfoMap，省略项目 ID 和 BOM 属性。接口是否必接、信号方向和容许电压来自独立的示例声明，不能从文件名或网络名推定。
