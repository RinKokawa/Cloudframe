// Pass to project.scene(). The function body is also a standalone Motion script.
export default ({article,to})=>{
  // 只改这一句：正文、高亮范围和镜头落点会一起更新。
  const quote = '在相同的测试条件下，AX 处理器将原本串行执行的任务拆分为多个可以同时运行的计算单元，单次处理延迟从 80 毫秒降至 50 毫秒，较基准方案缩短了 37.5%。'
  const paragraphs = [
    'LAB NOTES — The AX simulation compares two ways of scheduling the same task. A serial pipeline waits for one stage to finish before starting the next. The new scheduler identifies independent operations and runs them in parallel. A shared buffer keeps intermediate results close to the processing cores, reducing delays between stages. Both runs use identical input data and the same clock speed. These results illustrate the difference between latency and sustained throughput.',
    '实验室简报（模拟）——'+quote+'这项改动并未提高核心频率，而是减少了各执行单元之间的等待。测试同时记录了处理时间、峰值功率与单次任务消耗的能量。对于不同类型的工作负载，实际收益取决于任务之间的数据依赖关系，以及可同时运行的计算单元数量。',
    'The measurements also reveal a distinction between power and energy. Running several operations at once can increase instantaneous power, while reducing the total time spent on a task. The energy cost depends on the full power curve over that interval, not just its highest point. In the second run, the system returned to idle sooner and used less energy overall.',
    'A separate test examines the effect of memory bandwidth. Larger input batches can change the balance between computation and data transfer.'
  ]
  article({
    start:0,duration:3.6,title:'Inside AX: A Faster Path Through Parallel Processing',
    subtitle:'AX 并行架构技术简报',author:'Cloudframe Research',date:'2026.06.18  ·  模拟报告',
    section:'01   /   TECHNICAL NOTES     +     SYSTEMS',paragraphs,
    width:1400,size:36,leading:1.72,highlight:quote,ink:'#38ffbb',
    lens:'reading',distortion:.14,edgeBlur:1.35,chroma:1.3,vignette:.13,
    travel:0,reveal:0,scale:.93,rotate:-2.3,motionY:0
  },
  to(.25,{travel:.065,scale:.96,rotate:-1.6,motionY:2},'out'),
  to(.23,{travel:.43,scale:1,rotate:-.9,motionY:7},'in'),
  to(.18,{travel:.94,scale:1.043,rotate:-.24,motionY:5,reveal:.29},'linear'),
  to(.135,{travel:1.14,scale:1.063,rotate:-.08,motionY:1,reveal:.71},'out'),
  to(.24,{travel:.99,scale:1.07,rotate:0,motionY:0,reveal:1}),
  to(.22,{travel:1,scale:1.074}),
  to(2.345,{scale:1.106},'linear'))
}
