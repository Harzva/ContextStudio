'use strict';
const themes=[
 ['toybox','漫游手账','太空猫 · 白纸手绘','手帐 白纸 太空猫 可爱 白色 星球 童趣 绘本 轨道'],
 ['celadon','东方青绿','水墨 · 山水留白','山 青绿 东方 水墨 国风 中式 古风 绿色'],
 ['paper','纸艺 Bento','纸张 · 分格拼贴','纸艺 便当 手工 拼贴 白纸 纸张 格子'],
 ['aurora','极光年轮','渐变光环 · 深色','渐变 环形 光谱 彩色 暗色 黑色 紫色 夜空'],
 ['dusk','暮色云海','晚霞 · 紫色云层','日落 黄昏 暮色 云 雾 紫色 夜空 暗色'],
 ['swiss','瑞士撞色','几何 · 海报排版','几何 瑞士 简约 撞色 排版 海报 红色 黄蓝']
].map(([id,name,detail,tags])=>({id,name,detail,tags,src:'skins/'+id+'.webp',group:'report',ready:true}));
const music=[
 ['starlight','星光手账','轻快节拍'],['stroll','晴天散步','木吉他'],['night','夜班电台','电钢琴'],['none','只留音效','无配乐']
].map(([id,name,note])=>({id,name,note}));
const movies=[
 {id:'vibe',group:'motion',name:'会响的日历',detail:'54.4 秒 · 9∶16 · 有声',tags:'音乐 竖屏 章节 会响的日历 图标 智能体 MP4 配乐 60 帧 Vibe Motion HTML 编程语言 短片',ready:true,src:'media/cover.jpg',length:'00:54',body:'点亮用过的智能体，按天听日历翻过去。你的短片会按本机有数据的章节剪辑，时长可能不同。'},
 {id:'continue',group:'motion',name:'继续',detail:'58 秒 · 9∶16 · 有声',tags:'电影 3D 摄影 键盘 继续 Vibe Motion Remotion Blender 短片 竖屏',ready:false,src:'media/continue.jpg',length:'00:58',status:'定制样片',body:'一颗红色回车键，藏着 852 条短指令的答案。15 个镜头单独制作，键盘由 Blender 渲染，节奏、字幕与声音由创作者逐幕编排。'},
 {id:'journal',group:'motion',name:'玩具手账',detail:'节选 8.5 秒 · 无声',excerpt:true,tags:'太空猫 旧版 16 幕 Canvas Toybox 30 帧 竖版 回顾 Context Wrapped 往期 短片',ready:false,src:'media/journal.jpg',length:'00:08',status:'往期样片',body:'预览 16 幕手账的前两幕。原片由 Context Wrapped v2.4.0 生成，长 68.3 秒。猫咪和图表是逐帧绘制的。这支旧片关闭了声音，数据截至 12 月 6 日，共 10,644 次输入。'}
];
const prints=[
 ['poster','竖版海报','9∶16','1080 × 1920','poster-9x16','年度轨迹 长图 圆环 分享 竖屏 手机'],
 ['card','方形卡片','1∶1','1080 × 1080','card-1x1','活跃天数 朋友圈 方图 卡片 柱状图'],
 ['calendar','活跃年历','4∶5','1080 × 1350','calendar-4x5','日历 一年 热力图 小红书 每日 12 个月'],
 ['banner','横版封面','16∶9','1920 × 1080','banner-16x9','横图 封面 视频首图 横屏'],
 ['bili','B 站双比例封面','4∶3 / 16∶9','三种构图','bili-sync','哔哩哔哩 bilibili B站 Bili 封皮 键盘 继续 首页推荐 个人空间']
].map(([id,name,ratio,pixels,slug,tags])=>({id,name,ratio,pixels,slug,tags,group:'images',ready:id!=='bili',src:'art/'+slug+(id==='bili'?'.jpg':'.png'),detail:ratio+' · '+pixels,status:id==='bili'?'定制样例':''}));
const suite={group:'all',id:'annual',name:'2026 年度全套',detail:'互动网页、竖屏视频、四张分享图、三份配文',tags:'默认 整套 一键 全套',src:'skins/toybox.webp',ready:true};
const library=[suite,...themes,...movies,...prints];
const options=[['all','整套年报'],['report','网页'],['motion','视频'],['images','图片']];
const initial={all:'annual',report:'toybox',motion:'vibe',images:'poster'};
const modes={all:'整套年报',report:'网页',motion:'视频',images:'图片'};
const covers=[['sync','双比例同步','1920 × 1080'],['feed','首页推荐 · 4∶3','1440 × 1080'],['space','个人空间 · 16∶9','1920 × 1080']];
