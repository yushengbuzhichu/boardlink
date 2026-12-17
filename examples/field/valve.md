# 两米阀组支线，换一种线材还合格吗

现场维护时，线束供应商给了一份不同的导体直流电阻上限。先在两块板共用的工况上比较两种线材。这里用独立的演示参数，未接实物，未引用特定阀的规格。设备名是中文，端子使用 A01、X 和 R，线芯编号为 V、G。

从仓库根目录运行以下两条命令，也可以在「整机检查」导入[整机清单](valve-system.json)，进入「供电复核」并选择当前装配，再用「供电配置」载入任一份工况。

```sh
node bin/boardlink.mjs power examples/field/valve-system.json --profile examples/field/valve-nominal.json --scan
node bin/boardlink.mjs power examples/field/valve-system.json --profile examples/field/valve-power.json --scan
```

电源最小 12 V，阀组要求 11.75–12.50 V，最大 0.5 A。正线、回线各 2 m，均按导体 20 °C、两端接触电阻 4 和 6 mΩ 计算。单芯电阻等于 2 倍的每米电阻加 10 mΩ。满载往返压降等于两芯电阻之和乘 0.5 A。

|工况|单芯电阻|满载最低电压|相对最低要求|退出码|
|---|---:|---:|---:|---:|
|[AWG 24 参考值 84.2 mΩ/m](valve-nominal.json)|178.4 mΩ|11.8216 V|+71.6 mV|0|
|[指定电阻 130 mΩ/m](valve-power.json)|270 mΩ|11.7300 V|−20.0 mV|2|

第二份配置保留 AWG 字段，明确的 `dcr20` 优先。130 mΩ/m 是用于复现欠压的假设，不能据此推断任何特定产品的性能。演示只考察稳态。实际选线还须核对吸合电流、保持电压、线圈关断保护、温度和接触电阻变化。

`--scan` 另列逐芯断开。断 V 失去正线，断 G 失去回地。两项都用于定位。要把断 G 计入验收，可在第一条命令末尾追加 `--watch 支线:G`，这时即使正常供电合格也会返回 2。
