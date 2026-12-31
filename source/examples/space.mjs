export default ({scene3D,rect,text,to,wait})=>{
  // 舞台与标题在三维层之后方。胶囊、瓶盖、瓶身与标签都在运行时生成。
  const shot={start:0,duration:5}
  rect({...shot,width:1920,height:1080,color:'#061525'})
  for(let i=0;i<16;i++){
    rect({...shot,width:1660-i*80,height:1160-i*55,radius:530-i*25,
      color:'#1b958b',opacity:.048,glow:'#2497a3',blur:92})
  }
  for(let side of [-1,1]){
    text({...shot,x:960+side*180,y:520,size:362,weight:900,text:'?',color:'#60ffcc',glow:'#19ffab',blur:60,opacity:0},
      wait(2.42),to(.32,{x:960+side*505,opacity:1},'out'),to(.11,{opacity:.35}),to(.17,{opacity:1}),to(1.98,{scale:1.09}))
  }
  scene3D({...shot,count:96,seed:47,label:'AX–01',color:'#03c5cb',shell:'#fff8ef',speed:1,
    distance:12,fov:37,yaw:-118,heroScale:.83},
    to(1.7,{yaw:6,distance:8.55,heroScale:1},'out'),
    to(1.5,{yaw:-9,distance:8.25}),to(1.8,{yaw:19,distance:7.8}))
  text({...shot,text:'C F   /   O B J E C T   S T U D Y      +      0 7',x:960,y:80,size:24,color:'#d7f7f8',stroke:'#0e2331',outline:3})
  text({start:2.35,duration:2.65,text:'一款新药，究竟要走多远？',x:960,y:991,size:48,color:'#ffffff',stroke:'#091928',outline:7,opacity:0},to(.32,{y:953,opacity:1},'out'))
}
