# 空气监测站换线 · Raspberry Pi 4B 与 Sensirion SPS30

## 维护任务

颗粒物采集站有一根把传感器 SEL 接地的旧线。采集主机改为 UART 后，这根线能否不经修改继续使用？测试使用真实器件的资料，把旧线作为可重复的故障输入。没有在通电设备上制造错接。

|SPS30 端|树莓派 4B 端（排针物理脚号）|核对内容|
|---|---|---|
|1 VDD|2，5 V|示例用 5 V 标称点，允许范围 4.5 至 5.5 V|
|2 RX|8，GPIO14 TXD|主机发送，传感器接收|
|3 TX|10，GPIO15 RXD|传感器发送，主机接收|
|4 SEL|旧线连 14 地，UART 模式应悬空|已选 UART，SEL 明确声明禁止连接|
|5 GND|6，GND|公共参考地|

此处 J8、P1 是核对表中的接口代号。针号使用物理针号，和 BCM GPIO 编号分开。示例只列出涉及的针脚。没有引用用户设备或工程。

## 运行与解释

```sh
node bin/boardlink.mjs check examples/field/sps30.json
node bin/boardlink.mjs check examples/field/sps30.json --order 1,2,3,-,5
```

第一条报告 SEL 被接入的冲突，退出码 2。第二条在软件配置中取消该芯，模式冲突消失，保留一项接收端输入范围待确认，退出码 3。这里不把典型逻辑电压当成绝对最大输入额定值。

- 按资料表的条件，主机到传感器的高电平裕量为 2.60 − 2.31 = 0.29 V，低电平裕量为 0.99 − 0.40 = 0.59 V。反向得到 0.90 V 和 0.40 V。计算基于规定的温度和驱动条件，不包含长线噪声和传输损耗。
- SPS30 给出的 TX 高电平最大值为 3.37 V。引用的 BCM2711 接口表提供了接收逻辑阈值，但没有给出用于本例的输入耐压上限。该项留空，软件应请求复核，不能据此断言可直接上电。5 V 供电一项仅核对标称值，未校核压降、启动电流和供电余量。
- 本例未进行实物接线、上电、串口通信或准确度验证。如更换成其他型号，须重新确认针序和电气条件。

## 依据

1. [Sensirion SPS30 数据手册](https://sensirion.com/file/datasheet_sps30)，表 2 的电气条件、表 4 的针脚定义、图 2 的 UART 模式选择。数据手册列明测量模式开始的 200 ms 内风扇启动需求可达 80 mA。
2. [Raspberry Pi 官方 GPIO 电气规格](https://www.raspberrypi.com/documentation/computers/raspberry-pi.html)，BCM2711 产品表，输出参数按默认 4 mA 驱动条件读取。
3. [Raspberry Pi 串口配置](https://www.raspberrypi.com/documentation/computers/configuration.html)，GPIO14 和 GPIO15 的发送与接收映射。[4B 简化原理图](https://pip-assets.raspberrypi.com/categories/545-raspberry-pi-4-model-b/documents/RP-008345-DS-1-raspberry-pi-4-reduced-schematics.pdf)用于核对排针的供电与地。
