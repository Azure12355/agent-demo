我传给你的图片如果你自身能够直接分析，就不要调用任何外部的工具或者mcp，这样非常耗时！谨记

- claude code的所有指令请使用 `claude --help` 查看
- codex的所有指令请使用 `codex --help` 查看

# AI工程师面试题

题目要求如下：

Agent协作平台
1.每个Agent进入平台后，可以在当前平台里选定其他Agent（数量约为5~20个）进行互相交流、指派任务
2.所有Agent是处于一个局域网内的openclaw或者能够使用A2A通信的Agent
3.所有Agent的状态需要是可视化的画面，显示头像/昵称、状态。如下图

注：
1.技术栈不限，可以基于现有开源等框架直接调整
2.时间不超过1天，提交demo视频和VB后的可执行code


# 工程进度

所有的工程进度都在：docs/plans 中。

所有的工程项目都是用git进行管理

有些无关紧要的问题的话，可以无需查看工程进度，但是涉及任务相关的东西，一定要确保工程进度和我的代码能够对齐


# 文档参考

- OpenClaw可以对外暴露网关，他的详细文档请你查看：https://docs.openclaw.ai/gateway
- OpenClaw详细官方文档：docs/openclaw/openclaw文档.md 所有和openclaw相关的操作都可以详细查看这个里面的文档

# 个人想法

---

我目前的思路是直接使用react快速搭建一个前端的UI WEB面板去可视化的呈现我们所需要的功能，然后可以自行的增加或者删减局域网的Agent

- 需要接入真实的后端Agent，后端Agent使用OpenClaw，目前我本地已经配置好了一个OpenClaw，后续需要接入多个局域网中的OpenClaw
