import type {
  AchievementDef,
  AlbumId,
  CommonCardDef,
  DestinationDef,
  FriendDef,
  FriendId,
  FurnitureDef,
  FurnitureId,
  ItemDef,
  ItemId,
  MealDef,
  MealId,
  PostcardDef,
  SaveData,
  SeedDef,
  SeedId,
  ShopLevelDef,
  SpecialJourneyStepDef,
  SpecialNoteDef,
  URCardDef,
} from './types';

// ---------------------------------------------------------------------------
// 明信片：36 张常规 + 2 张奇遇（隐藏地点限定），地区 / 季节 / 稀有度 / 册别与素材一一对应
// 建筑册＝街巷、古厝、寺塔与城市风物；味道册＝吃食、茶事与节令食物；奇遇＝UR 联动限定
// ---------------------------------------------------------------------------
export const POSTCARDS: PostcardDef[] = [
  {
    id: 'postcard-ur-01-aixinshu-winter',
    title: '爱心树全员合照',
    region: '鼓楼区',
    season: '冬',
    rarity: 'UR',
    album: 'finale',
    story: '冬天的三坊七巷，榕树叶子落了一地，八位朋友在爱心树下挤成一排。快门响的时候，谁都不肯眨眼，怕错过任何一张脸。',
  },
  {
    id: 'postcard-sr-01-nanhoujie-winter',
    title: '南后街元宵灯会',
    region: '鼓楼区',
    season: '冬',
    rarity: 'SR',
    album: 'architecture',
    story: '元宵夜的南后街，灯谜一路挂到巷尾，菜总猜了三条全错，被小狐当场淘汰。倒是糖画摊把它勾住了脚——举着糖马一路走，影子比它高出一截。',
  },
  {
    id: 'postcard-n-01-yushan-winter',
    title: '于山定光塔下的早茶',
    region: '鼓楼区',
    season: '冬',
    rarity: 'N',
    album: 'taste',
    story: '于山脚下，白塔的影子慢慢挪进茶碗里，一壶茉莉花茶配两碟橄榄。阿橘把鱼丸汤搅出小漩涡，猫头鹰数着热气，数到第三轮才肯喝。',
  },
  {
    id: 'postcard-r-01-xihu-spring',
    title: '西湖春日湖景',
    region: '鼓楼区',
    season: '春',
    rarity: 'R',
    album: 'architecture',
    story: '春天的西湖边放纸船，仓鼠的小船装满零食，还没划远就沉了。青蛙捞了两趟，最后干脆同船一起下水，菜总在岸边喊慢点，自己先笑了。',
  },
  {
    id: 'postcard-r-02-shangxiahang-autumn',
    title: '上下杭的会馆下午',
    region: '台江区',
    season: '秋',
    rarity: 'R',
    album: 'architecture',
    story: '上下杭的老会馆门口，小狐支了个「听故事换茶」的小摊，一个下午听完了整条街的旧事。茶换到第三壶，它悄悄说故事比茶还便宜。',
  },
  {
    id: 'postcard-n-02-minjiang-summer',
    title: '闽江之心端午夜',
    region: '台江区',
    season: '夏',
    rarity: 'N',
    album: 'taste',
    story: '端午夜的闽江，龙舟只剩剪影，划船的号子隔着水传过来。菜总和猫头鹰坐在岸边分粽子，咸的甜的全留了下来。',
  },
  {
    id: 'postcard-n-03-aojiu-spring',
    title: '拗九节的一碗粥',
    region: '台江区',
    season: '春',
    rarity: 'N',
    album: 'taste',
    story: '拗九这天，菜总熬了一锅红枣花生龙眼的甜粥，挨家挨户送过去，连老榕树底下也放了一碗。风把粥香分给了整条巷子，谁都没客气。',
  },
  {
    id: 'postcard-sr-02-yantaishan-winter',
    title: '烟台山万国建筑',
    region: '仓山区',
    season: '冬',
    rarity: 'SR',
    album: 'architecture',
    story: '冬日的烟台山，老洋房一层层铺上石阶，菜总和朋友们一路爬。爬到一半回头看，整条闽江都在脚下慢慢流，阿橘喘着气说石阶比想象中多。',
  },
  {
    id: 'postcard-n-04-luozhou-winter',
    title: '螺洲古镇',
    region: '仓山区',
    season: '冬',
    rarity: 'N',
    album: 'architecture',
    story: '螺洲的冬天很安静，马鞍墙下有条小运河。菜总和蜥蜴选了最慢的那条路走，走到桥洞时天黑了一半，桥洞里的水声忽然放大。',
  },
  {
    id: 'postcard-r-03-liangcuo-autumn',
    title: '梁厝耕读',
    region: '仓山区',
    season: '秋',
    rarity: 'R',
    album: 'architecture',
    story: '梁厝的秋天在晒谷，小狐抱书、菜总抱谷，穿过天井的时候像赶考又像赶集。仓鼠负责在边上捡漏下的穗，捡得比谁都认真。',
  },
  {
    id: 'postcard-r-04-gushan-summer',
    title: '鼓山涌泉寺',
    region: '晋安区',
    season: '夏',
    rarity: 'R',
    album: 'architecture',
    story: '夏天的鼓山，松涛从半山腰一阵阵涌上来，菜总爬得比预想慢。仓鼠在涌泉寺的石阶上歇脚，晨雾还没散，阿橘数台阶数到一半就看云去了。',
  },
  {
    id: 'postcard-sr-03-shoushanshi-autumn',
    title: '寿山石',
    region: '晋安区',
    season: '秋',
    rarity: 'SR',
    album: 'architecture',
    story: '寿山石作坊里，狐狸师傅刻得专注，凿子沙沙响。菜总盯着一块带桃花色的石头看了整整一个下午，走的时候什么都没买，师傅还是替它包了一小片碎石。',
  },
  {
    id: 'postcard-n-05-senlingongyuan-spring',
    title: '森林公园',
    region: '晋安区',
    season: '春',
    rarity: 'N',
    album: 'architecture',
    story: '森林公园的春天开满花，树懒按自己的节奏走在前面。菜总不好意思催，只好把话说得再慢一点，结果比树懒还慢。',
  },
  {
    id: 'postcard-sr-04-chuanzheng-winter',
    title: '船政文化',
    region: '马尾区',
    season: '冬',
    rarity: 'SR',
    album: 'architecture',
    story: '马尾船政的旧军舰泊在江边，江风夹着铁锈味。猫头鹰说这里是中国近代船政的起点，菜总听得很认真，巴不得再听一遍。',
  },
  {
    id: 'postcard-r-05-luoxingta-winter',
    title: '罗星塔',
    region: '马尾区',
    season: '冬',
    rarity: 'R',
    album: 'architecture',
    story: '黄昏的罗星塔立在江边，闽江两条支流在这里汇合，水流撞出一圈圈涟漪。蜜蜂在船头绕了三圈才肯走，说想给塔也带一句话。',
  },
  {
    id: 'postcard-n-06-langqi-summer',
    title: '琅岐海岛',
    region: '马尾区',
    season: '夏',
    rarity: 'N',
    album: 'architecture',
    story: '琅岐岛的夏天有沙滩和渔船，青蛙在海边跳来跳去，追着浪花退下去的地方。菜总负责在伞下看行李，看久了自己也想下去踩一脚。',
  },
  {
    id: 'postcard-n-07-bingxin-autumn',
    title: '冰心故居',
    region: '长乐区',
    season: '秋',
    rarity: 'N',
    album: 'architecture',
    story: '长乐冰心故居的院子里落满秋叶，阿橘趴在书旁打盹。菜总把脚步放得很轻很轻，怕惊扰了那些安静翻动的书页。',
  },
  {
    id: 'postcard-r-06-xianyinggong-spring',
    title: '显应宫 · 妈祖',
    region: '长乐区',
    season: '春',
    rarity: 'R',
    album: 'architecture',
    story: '春天的显应宫前香火缭绕，妈祖像望着归港的渔船，风里都是檀香和海盐味。狐狸替所有出海的人上了一炷香，回头的路上小脸熏得发红。',
  },
  {
    id: 'postcard-r-07-tanshishan-autumn',
    title: '昙石山',
    region: '闽侯县',
    season: '秋',
    rarity: 'R',
    album: 'architecture',
    story: '昙石山的秋天，仓鼠蹲在探方边，菜总把手伸进沙土里摸陶片的边缘。几千年前的东西第一次见到阳光，两只都屏住了呼吸。',
  },
  {
    id: 'postcard-n-08-qishan-summer',
    title: '旗山',
    region: '闽侯县',
    season: '夏',
    rarity: 'N',
    album: 'architecture',
    story: '夏天的旗山云很低，猫头鹰停在石阶扶手上，菜总一路数着台阶数到山顶。回头时云已经飘到脚下，小蜥蜴直说它是走错了方向。',
  },
  {
    id: 'postcard-n-09-ganlan-spring',
    title: '橄榄',
    region: '闽侯县',
    season: '春',
    rarity: 'N',
    album: 'taste',
    story: '闽侯的橄榄树下，仓鼠勇敢地咬了第一口，表情从期待变成一言难尽，菜总笑得叶子都抖了。回程时它又伸嘴，理由是「练练第二口」。',
  },
  {
    id: 'postcard-n-10-huangqi-summer',
    title: '黄岐渔港',
    region: '连江县',
    season: '夏',
    rarity: 'N',
    album: 'architecture',
    story: '清晨的黄岐渔港，船刚靠岸，渔网摊了一地，湿漉漉的鱼鳞反着光。青蛙在缆绳之间跳来跳去，比鱼还先归了队。',
  },
  {
    id: 'postcard-r-08-qida-summer',
    title: '奇达渔排 · 鲍鱼',
    region: '连江县',
    season: '夏',
    rarity: 'R',
    album: 'taste',
    story: '奇达的海上渔排一间连一间，浪把木板晃得吱呀响。蜜蜂挨家拜访，回来时背上沾着一点鲍鱼笼的咸味，说海的味道要慢慢讲。',
  },
  {
    id: 'postcard-r-09-she-spring',
    title: '畲族文化',
    region: '罗源县',
    season: '春',
    rarity: 'R',
    album: 'architecture',
    story: '罗源畲族的三月三，刺绣和山歌一起上场，狐狸被拉进队伍里，转圈转得围巾都飞了。菜总在边上跟着节奏拍手，拍得比歌还响。',
  },
  {
    id: 'postcard-n-11-xiuzhengu-summer',
    title: '秀珍菇',
    region: '罗源县',
    season: '夏',
    rarity: 'N',
    album: 'taste',
    story: '罗源的菇棚里暖乎乎的，一篮篮秀珍菇刚采下来还带着潮气。树懒负责洗，菜总负责尝，分工非常合理，只是树慢了一拍。',
  },
  {
    id: 'postcard-n-12-honglin-spring',
    title: '宏琳厝',
    region: '闽清县',
    season: '春',
    rarity: 'N',
    album: 'architecture',
    story: '闽清宏琳厝的春天，夯土墙围出一个安静的大院，回声追着脚步响。蜥蜴沿着墙根探险，一走就是半日，菜总在院里等得都睡着了。',
  },
  {
    id: 'postcard-n-13-fengan-autumn',
    title: '茶口粉干',
    region: '闽清县',
    season: '秋',
    rarity: 'N',
    album: 'taste',
    story: '秋阳下的闽清茶口，粉干一排排挂在竹架上，风一吹轻轻摆。阿橘蹲在旁边看得比谁都专注，菜总说它在挑最直的那条粉干。',
  },
  {
    id: 'postcard-r-10-songkou-autumn',
    title: '嵩口古镇',
    region: '永泰县',
    season: '秋',
    rarity: 'R',
    album: 'architecture',
    story: '永泰嵩口的秋天，老商铺沿河排开，木门上的漆剥了一角。狐狸走在青石街上，尾巴沾了一点桂花香，回头说河比街香。',
  },
  {
    id: 'postcard-n-14-qingyun-summer',
    title: '青云山',
    region: '永泰县',
    season: '夏',
    rarity: 'N',
    album: 'architecture',
    story: '青云山的夏天有瀑布，水声轰隆隆盖过说话声。猫头鹰在瀑布边站成了一个小小的雕塑，菜总喊了三遍它才回头。',
  },
  {
    id: 'postcard-n-15-zhuangzhai-spring',
    title: '庄寨',
    region: '永泰县',
    season: '春',
    rarity: 'N',
    album: 'architecture',
    story: '春天去永泰的庄寨，寨门一开，青蛙第一个跳进去，回头招呼大家快点。仓鼠慢了一拍，青蛙又绕出来催了一遍。',
  },
  {
    id: 'postcard-n-16-shipaiyang-summer',
    title: '石牌洋',
    region: '平潭县',
    season: '夏',
    rarity: 'N',
    album: 'architecture',
    story: '平潭石牌洋的两块海蚀柱立在蓝水里，浪从石缝里穿过。蜜蜂坐在船头看了很久，说想在这里住下来，菜总说至少先看完退潮。',
  },
  {
    id: 'postcard-n-17-fengchetian-spring',
    title: '长江澳风车田',
    region: '平潭县',
    season: '春',
    rarity: 'N',
    album: 'architecture',
    story: '春天的长江澳，白色风车一排排转着，海风把草吹得齐刷刷倒。仓鼠在草地上滚了三个跟头，说是被风吹的。',
  },
  {
    id: 'postcard-ssr-01-lanyanlei-summer',
    title: '蓝眼泪',
    region: '平潭县',
    season: '夏',
    rarity: 'SSR',
    album: 'architecture',
    story: '夏天夜里，平潭的海忽然亮成蓝绿色，浪头一起一落都是荧光。菜总和猫头鹰站在星空下，谁都没说话，怕一开口就把光吓跑了。',
  },
  {
    id: 'postcard-sr-05-shizhushan-autumn',
    title: '石竹山祈梦',
    region: '福清市',
    season: '秋',
    rarity: 'SR',
    album: 'architecture',
    story: '秋天的石竹山，香客在殿前祈梦，狐狸也合了眼，不知道梦到了什么。醒来时它说梦还没做完，得再爬一趟。',
  },
  {
    id: 'postcard-n-18-guangbing-winter',
    title: '光饼',
    region: '福清市',
    season: '冬',
    rarity: 'N',
    album: 'taste',
    story: '福清街头的冬天，光饼刚出炉，芝麻香烫得整条街都是。仓鼠烫得左右手倒来倒去，还是先咬了一大口，菜总在旁边看得直乐。',
  },
  {
    id: 'postcard-ssr-02-huangbo-autumn',
    title: '黄檗文化 · 茶会',
    region: '福清市',
    season: '秋',
    rarity: 'SSR',
    album: 'taste',
    story: '黄檗寺的秋日茶会，朋友们围炉分茶，茶香顺着廊柱飘出去，把整个下午都泡软了。阿橘靠着柱脚睡了一觉，醒来茶还是热的。',
  },
  // ---- 奇遇：只有 UR 卡解锁的隐藏地点才会带回，抽到前不占任何图鉴卡位 ----
  {
    id: 'postcard-sp-01-chuanzheng-night',
    title: '船政夜航',
    region: '马尾区',
    season: '冬',
    rarity: 'UR',
    album: 'special',
    story: '夜里的旧船坞亮起灯，江风把围巾吹得老高，菜总和朋友们站在船头。远处一声汽笛，像是从很多年前传来的，大家都没敢说话。',
  },
  {
    id: 'postcard-sp-02-chuanzheng-dock',
    title: '船坞的灯',
    region: '马尾区',
    season: '冬',
    rarity: 'SSR',
    album: 'special',
    story: '散场以后，船坞只剩一盏灯。猫头鹰说，造船的人都会给船留一盏灯，怕它夜里找不到岸。菜总回头看了很久，说下次来早点。',
  },
];

export const POSTCARD_BY_ID = new Map(POSTCARDS.map((p) => [p.id, p]));

export const SPECIAL_POSTCARDS = POSTCARDS.filter((p) => p.album === 'special');

/** 图鉴册名（含奇遇册）。 */
export function albumName(album: AlbumId): string {
  return album === 'architecture' ? '建筑册' : album === 'taste' ? '味道册' : album === 'special' ? '奇遇' : '终章';
}

// ---------------------------------------------------------------------------
// 目的地：13 个区县，三档距离，店铺等级解锁
// ---------------------------------------------------------------------------
export const DESTINATIONS: DestinationDef[] = [
  { id: 'gulou', name: '鼓楼区', tier: 1, blurb: '三坊七巷、白塔与老城的慢日子', postcardIds: ['postcard-ur-01-aixinshu-winter', 'postcard-sr-01-nanhoujie-winter', 'postcard-n-01-yushan-winter', 'postcard-r-01-xihu-spring'] },
  { id: 'taijiang', name: '台江区', tier: 1, blurb: '上下杭的会馆与闽江夜色', postcardIds: ['postcard-r-02-shangxiahang-autumn', 'postcard-n-02-minjiang-summer', 'postcard-n-03-aojiu-spring'] },
  { id: 'cangshan', name: '仓山区', tier: 1, blurb: '烟台山的老洋房与螺洲水道', postcardIds: ['postcard-sr-02-yantaishan-winter', 'postcard-n-04-luozhou-winter', 'postcard-r-03-liangcuo-autumn'] },
  { id: 'jinan', name: '晋安区', tier: 2, blurb: '鼓山松涛、寿山石与森林步道', postcardIds: ['postcard-r-04-gushan-summer', 'postcard-sr-03-shoushanshi-autumn', 'postcard-n-05-senlingongyuan-spring'] },
  { id: 'mawei', name: '马尾区', tier: 2, blurb: '船政旧事与罗星塔的江风', postcardIds: ['postcard-sr-04-chuanzheng-winter', 'postcard-r-05-luoxingta-winter', 'postcard-n-06-langqi-summer'] },
  { id: 'changle', name: '长乐区', tier: 2, blurb: '冰心故居与海边的妈祖香火', postcardIds: ['postcard-n-07-bingxin-autumn', 'postcard-r-06-xianyinggong-spring'] },
  { id: 'minhou', name: '闽侯县', tier: 2, blurb: '旗山云海与橄榄树的春天', postcardIds: ['postcard-r-07-tanshishan-autumn', 'postcard-n-08-qishan-summer', 'postcard-n-09-ganlan-spring'] },
  { id: 'lianjiang', name: '连江县', tier: 3, blurb: '黄岐渔港与奇达的海上渔排', postcardIds: ['postcard-n-10-huangqi-summer', 'postcard-r-08-qida-summer'] },
  { id: 'luoyuan', name: '罗源县', tier: 3, blurb: '畲族三月三与菇棚的夏天', postcardIds: ['postcard-r-09-she-spring', 'postcard-n-11-xiuzhengu-summer'] },
  { id: 'minqing', name: '闽清县', tier: 3, blurb: '宏琳厝的大院与茶口粉干', postcardIds: ['postcard-n-12-honglin-spring', 'postcard-n-13-fengan-autumn'] },
  { id: 'yongtai', name: '永泰县', tier: 3, blurb: '嵩口古镇、青云山与庄寨', postcardIds: ['postcard-r-10-songkou-autumn', 'postcard-n-14-qingyun-summer', 'postcard-n-15-zhuangzhai-spring'] },
  { id: 'pingtan', name: '平潭县', tier: 3, blurb: '石牌洋、风车田与蓝眼泪', postcardIds: ['postcard-n-16-shipaiyang-summer', 'postcard-n-17-fengchetian-spring', 'postcard-ssr-01-lanyanlei-summer'] },
  { id: 'fuqing', name: '福清市', tier: 3, blurb: '石竹山祈梦与黄檗茶会', postcardIds: ['postcard-sr-05-shizhushan-autumn', 'postcard-n-18-guangbing-winter', 'postcard-ssr-02-huangbo-autumn'] },
];

// ---------------------------------------------------------------------------
// UR 联动：主项目抽到指定 UR 卡后，解锁菜总的隐藏地点。
// 后续新增联动只需在 UR_CARDS / SPECIAL_DESTINATIONS / SPECIAL_NOTES / 特殊明信片四处补齐。
// ---------------------------------------------------------------------------
export const UR_CARDS: URCardDef[] = [
  {
    id: 'card-ur-02-chuanzheng',
    name: '船政军舰',
    rarity: 'UR',
    poi: '马尾船政',
    desc: '马尾船政的汽笛与军旗，属于闽都传奇。',
    sceneId: 'hidden-chuanzheng-night',
  },
  {
    id: 'card-ur-01-sanfang-qixiang-night',
    name: '三坊七巷灯会',
    rarity: 'UR',
    poi: '三坊七巷',
    desc: '三坊七巷灯会的万盏灯，属于闽都夜色。',
    sceneId: 'hidden-sanfang-lantern',
  },
  {
    id: 'card-ur-02-min-river-light-show',
    name: '闽江两岸灯光秀',
    rarity: 'UR',
    poi: '闽江',
    desc: '闽江两岸的灯光秀，江面亮成一条光的河。',
    sceneId: 'hidden-minjiang-lights',
  },
  {
    id: 'card-ur-03-twin-pagodas',
    name: '双塔同框',
    rarity: 'UR',
    poi: '三坊七巷',
    desc: '白塔与乌塔在月夜里同框，是福州的坐标。',
    sceneId: 'hidden-twin-pagodas',
  },
  {
    id: 'card-ur-04',
    name: '闽安古镇',
    rarity: 'UR',
    poi: '闽安',
    desc: '闽安古镇的石板路与古炮台，属于闽都旧事。',
    sceneId: 'hidden-minan-ancient',
  },
];

export const UR_CARD_BY_ID = new Map(UR_CARDS.map((c) => [c.id, c]));

export const SPECIAL_DESTINATIONS: DestinationDef[] = [
  {
    id: 'hidden-chuanzheng-night',
    name: '船政旧船坞',
    tier: 2,
    blurb: '夜里才开的旧船坞，只有见过船政军舰的人才找得到。',
    postcardIds: ['postcard-sp-01-chuanzheng-night', 'postcard-sp-02-chuanzheng-dock'],
    hidden: true,
    urCardId: 'card-ur-02-chuanzheng',
    regionId: 'mawei',
    rewardDust: 55,
    rewardFragments: 20,
    repeatDust: 40,
    repeatFragments: 18,
  },
  {
    id: 'hidden-sanfang-lantern',
    name: '三坊七巷灯会巷',
    tier: 2,
    blurb: '没有灯牌的巷子，只有见过三坊七巷灯会万盏灯的人，才认得夜里的入口。',
    postcardIds: [],
    hidden: true,
    urCardId: 'card-ur-01-sanfang-qixiang-night',
    regionId: 'gulou',
    rewardDust: 60,
    rewardFragments: 24,
    repeatDust: 45,
    repeatFragments: 18,
  },
  {
    id: 'hidden-minjiang-lights',
    name: '闽江灯光秀夜航',
    tier: 2,
    blurb: '江面亮成光的河，只有看过闽江灯光秀的人，才认得这条夜航的船。',
    postcardIds: [],
    hidden: true,
    urCardId: 'card-ur-02-min-river-light-show',
    regionId: 'taijiang',
    rewardDust: 80,
    rewardFragments: 30,
    repeatDust: 60,
    repeatFragments: 22,
  },
  {
    id: 'hidden-twin-pagodas',
    name: '双塔月夜',
    tier: 2,
    blurb: '白塔与乌塔在月夜里同框，只有双塔同框的人，才听得懂塔影里那声钟。',
    postcardIds: [],
    hidden: true,
    urCardId: 'card-ur-03-twin-pagodas',
    regionId: 'gulou',
    rewardDust: 55,
    rewardFragments: 20,
    repeatDust: 40,
    repeatFragments: 15,
  },
  {
    id: 'hidden-minan-ancient',
    name: '闽安古镇夜',
    tier: 2,
    blurb: '石板路在夜里会回声，只有走过闽安古镇的人，才知道哪扇门后还亮着灯。',
    postcardIds: [],
    hidden: true,
    urCardId: 'card-ur-04',
    regionId: 'mawei',
    rewardDust: 70,
    rewardFragments: 26,
    repeatDust: 50,
    repeatFragments: 19,
  },
];

export const SPECIAL_DESTINATION_BY_ID = new Map(SPECIAL_DESTINATIONS.map((d) => [d.id, d]));

/** 隐藏地点的固定剧情：不随机，让每次误入都像一段完整的小故事。 */
export const SPECIAL_JOURNEY_STEPS: Record<string, SpecialJourneyStepDef[]> = {
  'hidden-chuanzheng-night': [
    { kind: 'walk', title: '夜里往马尾去', text: '菜总没有说要去哪，只在门口回头看了一眼，像是确认你还在。' },
    { kind: 'sight', title: '旧船坞的灯', text: '闽江边的风带着铁锈味，船坞深处亮着一盏昏黄的灯，照着一艘很老的船。' },
    { kind: 'encounter', title: '猫头鹰的讲解', text: '猫头鹰蹲在缆桩上，说这里以前能听见整条江的汽笛。菜总听得很认真。' },
    { kind: 'sight', title: '船政夜航', text: '灯一盏一盏亮起来，水面把船影拉得很长。菜总在船头站了很久，像是在等一声很远的汽笛。' },
    { kind: 'walk', title: '回家的路', text: '回程的路很安静，菜总的包里多了一张照片和几页旧纸。' },
  ],
  'hidden-sanfang-lantern': [
    { kind: 'walk', title: '顺着灯影走', text: '菜总没看地图，只顺着巷口漏出来的灯光往里走，像在找一串没数完的灯。' },
    { kind: 'sight', title: '万盏灯的巷', text: '巷子深处挂满了灯，一盏一盏连成一条光的小河，照得石板路发亮。' },
    { kind: 'encounter', title: '卖灯人的话', text: '卖灯的老人说，灯会的灯不是看的，是一盏一盏数的。菜总仰着头，数得很认真。' },
    { kind: 'sight', title: '灯影里的旧墙', text: '灯影在老墙上晃，墙上的旧字被照得忽明忽暗，像是有人刚写下又擦去。' },
    { kind: 'walk', title: '提灯回家', text: '回程菜总提着一盏小灯，说把灯带回去，夜里就不怕找不到这条巷子了。' },
  ],
  'hidden-minjiang-lights': [
    { kind: 'walk', title: '江边等船', text: '菜总站在江边，看着对岸的灯一点一点亮起来，像是等一条会发光的船。' },
    { kind: 'sight', title: '两岸的光河', text: '闽江两岸的灯连成两条光带，江面被映成一条缓缓流动的银河。' },
    { kind: 'encounter', title: '夜航的船夫', text: '船夫说，灯光秀的船只在江心转一圈，看得最清楚的，是站在岸边的人。' },
    { kind: 'sight', title: '江心的倒影', text: '灯光在江心聚成一圈，菜总盯着那圈光，说江底下也有一个亮着的夜。' },
    { kind: 'walk', title: '沿江而归', text: '回程沿着江走，身后的灯渐远，菜总的包里多了一片江上的光。' },
  ],
  'hidden-twin-pagodas': [
    { kind: 'walk', title: '往双塔去', text: '菜总没说话，只往两塔的方向走，像是知道月夜的钟声会从那里传来。' },
    { kind: 'sight', title: '双塔同框', text: '白塔与乌塔在月夜里并肩站着，两道塔影落在同一片屋顶上，像一幅旧画。' },
    { kind: 'encounter', title: '守塔人的钟', text: '守塔人说，双塔的钟一敲，整座城都能听见。菜总屏住呼吸，等那声钟。' },
    { kind: 'sight', title: '塔影里的城', text: '塔影把老城的屋脊连成一条线，菜总说，原来城是围着两塔一圈一圈长出来的。' },
    { kind: 'walk', title: '月下归途', text: '回程的月色很亮，菜总的影子被拉得很长，一直铺到两塔的脚下。' },
  ],
  'hidden-minan-ancient': [
    { kind: 'walk', title: '石板路的回声', text: '菜总踩着古镇的石板路，每一步都有清晰的回声，像是石板在跟他说话。' },
    { kind: 'sight', title: '古炮台的夜', text: '古炮台在夜里静默着，江风从炮眼灌进来，带着几百年前同样的潮气。' },
    { kind: 'encounter', title: '守夜的猫', text: '一只猫蹲在古井边，说这条街的夜，只有走过古镇的人才听得懂。' },
    { kind: 'sight', title: '亮着的门', text: '老街的一扇门后还亮着灯，菜总在门口站了一会儿，没有敲门，只是看了看。' },
    { kind: 'walk', title: '回声里归家', text: '回程的石板路把回声一路送回来，菜总说，古镇的夜，是会跟着人走的。' },
  ],
};

export const SPECIAL_NOTES: SpecialNoteDef[] = [
  {
    id: 'note-chuanzheng-01',
    sceneId: 'hidden-chuanzheng-night',
    title: '船坞的旧纸',
    text: '一页从旧账本上掉下来的纸，上面用铅笔写着：「今日下水，风平。」日期已经模糊。',
  },
  {
    id: 'note-chuanzheng-02',
    sceneId: 'hidden-chuanzheng-night',
    title: '没寄出的信',
    text: '一封没有寄出的信，收信人只写了「造船的人」。信里说，等船开出闽江，记得回头看看岸上的灯。',
  },
  {
    id: 'note-chuanzheng-03',
    sceneId: 'hidden-chuanzheng-night',
    title: '菜总的便签',
    text: '菜总歪歪扭扭地写：原来船不是开走的，是被人一盏灯一盏灯送走的。',
  },
  {
    id: 'note-sanfang-01',
    sceneId: 'hidden-sanfang-lantern',
    title: '灯会的旧票根',
    text: '一张压得平整的旧票根，上面印着「三坊七巷灯会」，年份已经看不清，只认得那盏灯。',
  },
  {
    id: 'note-sanfang-02',
    sceneId: 'hidden-sanfang-lantern',
    title: '灯下的许愿签',
    text: '一根系在灯绳上的许愿签，字迹被灯影烤得发黄，写的是：愿每年的灯会，都有人替我数灯。',
  },
  {
    id: 'note-sanfang-03',
    sceneId: 'hidden-sanfang-lantern',
    title: '菜总的灯谜',
    text: '菜总写下一张灯谜：万盏灯，一条巷，数得完的是灯，数不完的是夜。',
  },
  {
    id: 'note-minjiang-01',
    sceneId: 'hidden-minjiang-lights',
    title: '夜航的船票',
    text: '一张夜航的旧船票，票根上印着「闽江灯光秀」，日期被江水浸得发白。',
  },
  {
    id: 'note-minjiang-02',
    sceneId: 'hidden-minjiang-lights',
    title: '船夫的旧话',
    text: '船夫留下的一张字条：江上的光，是两岸的人一起点亮的，别只记着江心那圈。',
  },
  {
    id: 'note-minjiang-03',
    sceneId: 'hidden-minjiang-lights',
    title: '菜总的江景画',
    text: '菜总用蜡笔在纸上画了一条发光的江，说这比照片更像那晚的夜。',
  },
  {
    id: 'note-pagodas-01',
    sceneId: 'hidden-twin-pagodas',
    title: '守塔人的钟谱',
    text: '一页手抄的钟谱，写着双塔晨钟暮鼓的时辰，边角被月色晒得发脆。',
  },
  {
    id: 'note-pagodas-02',
    sceneId: 'hidden-twin-pagodas',
    title: '塔下的旧碑文',
    text: '一段塔下的碑文残片，说的是两塔并肩的由来，字迹被风雨磨得只剩几个整句。',
  },
  {
    id: 'note-pagodas-03',
    sceneId: 'hidden-twin-pagodas',
    title: '菜总的钟声记',
    text: '菜总记下：双塔的钟，敲一声，整座城都会安静下来，然后慢慢亮起来。',
  },
  {
    id: 'note-minan-01',
    sceneId: 'hidden-minan-ancient',
    title: '古镇的旧门牌',
    text: '一块钉在老墙上的旧门牌，漆皮剥落，只认得「闽安」两个字和一串模糊的门号。',
  },
  {
    id: 'note-minan-02',
    sceneId: 'hidden-minan-ancient',
    title: '炮台的旧弹壳',
    text: '一枚从古炮台边捡到的旧弹壳，被江风磨得光滑，像是被人擦了很多年。',
  },
  {
    id: 'note-minan-03',
    sceneId: 'hidden-minan-ancient',
    title: '菜总的夜行记',
    text: '菜总写着：古镇的夜会跟着人走，回声比路还长，走到哪，回声就送到哪。',
  },
];

export const SPECIAL_NOTE_BY_ID = new Map(SPECIAL_NOTES.map((n) => [n.id, n]));

/** 隐藏地点概率：第一次误入给高一点，之后回到低概率。 */
export const HIDDEN_TRIP_CHANCE_FIRST = 0.5;
export const HIDDEN_TRIP_CHANCE_REPEAT = 0.2;
/** 隐藏地点一趟固定约 5 小时（再叠加摇椅/便当修正）。 */
export const SPECIAL_TRIP_DURATION_MS = 5 * 3_600_000;

/** 全部可去地点（含隐藏）——只用于显示/结算查表，不用于随机池。 */
export const DESTINATION_BY_ID = new Map([...DESTINATIONS, ...SPECIAL_DESTINATIONS].map((d) => [d.id, d]));

// ---------------------------------------------------------------------------
// 背包道具
// ---------------------------------------------------------------------------
export const ITEMS: Record<ItemId, ItemDef> = {
  food: { id: 'food', name: '干粮', desc: '出门的底气。', slot: 'food', fragmentCost: 5 },
  umbrella: { id: 'umbrella', name: '雨伞', desc: '让菜总更愿意走中程。', slot: 'umbrella', fragmentCost: 10 },
  map: { id: 'map', name: '地图', desc: '让菜总更愿意走远端。', slot: 'map', fragmentCost: 15 },
  tea: { id: 'tea', name: '茉莉花茶', desc: '多带回 40 尘。', slot: 'special', fragmentCost: 12 },
  seal: { id: 'seal', name: '寿山石印章', desc: '明信片保底 SR。', slot: 'special', fragmentCost: 18 },
  clover: { id: 'clover', name: '四叶草', desc: '路上少遇挫折。', slot: 'special', fragmentCost: 30 },
};

export const ITEM_ORDER: ItemId[] = ['food', 'umbrella', 'map', 'tea', 'seal', 'clover'];

// ---------------------------------------------------------------------------
// 店铺等级
// ---------------------------------------------------------------------------
export const SHOP_LEVELS: ShopLevelDef[] = [
  { level: 1, name: '小店', desc: '一间暖黄的小店，门口挂着一盏灯。', bg: '', buildNeed: 0 },
  { level: 2, name: '房子', desc: '有了院子，菜总的活动半径变大了。', bg: '', buildNeed: 80 },
  { level: 3, name: '地标', desc: '老城里有名气的门面，菜总能走到最远的地方。', bg: '', buildNeed: 200 },
];

/** v1 场景：yard/indoor 双场景，横竖屏各一套背景与空态变体。 */
export const SCENES = {
  yard: {
    portrait: 'assets/caizong-v1/backgrounds/yard_portrait.webp',
    landscape: 'assets/caizong-v1/backgrounds/yard_landscape.webp',
    portraitEmpty: 'assets/caizong-v1/backgrounds/yard_portrait_empty.webp',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/yard_landscape_empty.webp',
  },
  indoor: {
    portrait: 'assets/caizong-v1/backgrounds/indoor_portrait.webp',
    landscape: 'assets/caizong-v1/backgrounds/indoor_landscape.webp',
    portraitEmpty: 'assets/caizong-v1/backgrounds/indoor_portrait_empty.webp',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/indoor_landscape_empty.webp',
  },
} as const;

export function shopLevelDef(level: 1 | 2 | 3): ShopLevelDef {
  return SHOP_LEVELS[level - 1];
}

// ---------------------------------------------------------------------------
// 旅行日记：每个区县两条模板
// ---------------------------------------------------------------------------
export const DIARY_TEXTS: Record<string, string[]> = {
  gulou: [
    '在三坊七巷转了很久，游客举着手机拍来拍去。我在巷口的石阶上坐了一会儿，榕树把影子铺了一地，谁也没催我。',
    '白塔下面有卖茉莉花茶的阿姨，铜壶一响，茉莉香就漫过来。阿姨说我今天看起来很有精神，我没告诉人家，只是没睡好。',
  ],
  taijiang: [
    '闽江边风很大，围巾绕了两圈还是灌进领口。一条船经过时汽笛响得像在打招呼，我挥手挥到船远了才放下手。',
    '上下杭的木门都旧旧的，漆皮翘起来一条条。茶香从门缝里飘出来，我站着闻了很久，店里的猫探头看我，像在问是不是要买。',
  ],
  cangshan: [
    '烟台山的石阶比想象中多，爬到一半我就坐下看江了。老洋房的墙皮一块块剥落，江风把帽子吹跑一次，追回来时腿都酸了。',
    '螺洲的小河边有人在洗菜，水声哗啦哗啦很好听。我蹲在桥上看了一下午，回家时口袋里多了两颗小石子，说是桥借我的。',
  ],
  jinan: [
    '鼓山的松树很高，风穿过的时候像有人在耳边说话。我侧了半边耳朵，没听清说了什么，云倒是慢悠悠走了很远。',
    '寿山石的作坊里很安静，凿子沙沙响。我差点睡着，师傅抬头递来一小片碎石，说这个送你，然后又低头忙自己的了。',
  ],
  mawei: [
    '船政的老军舰比想象中大很多，铁皮上的锈一层压着一层。我仰头看了很久，脖子酸了也没舍得走。',
    '罗星塔的江风把叶子吹得哗哗响，闽江两条水在这里撞出涟漪。我在塔下捡了一块圆圆的小石子，揣了一路。',
  ],
  changle: [
    '冰心故居的院子里有一棵很老的树，叶子落下来又落下来。我在树下翻了一页书，没看懂，树也没催我。',
    '显应宫的香火味很好闻，混着一点海盐。我学着别人双手合十，许了一个很小的愿望，出来时香灰落在鼻尖上。',
  ],
  minhou: [
    '旗山的云低得好像伸手就能摸到。我伸了手，没摸到，指尖倒先凉了一下，只好把云留给下一趟。',
    '橄榄的味道很奇怪，涩里带一点回甘。我咬了一口就后悔了，酸得眯眼，后来又伸手想拿第二颗。',
  ],
  lianjiang: [
    '黄岐渔港的早晨很吵，船、网、海鸥，还有喊着号子的叔叔。我坐在缆绳上看了很久，鞋底沾了一圈鱼鳞。',
    '奇达的渔排晃啊晃的，浪把木板压得吱呀响。我第一次知道海也会打瞌睡，趴在笼子边差点跟着晃。',
  ],
  luoyuan: [
    '畲族的姐姐们唱歌很好听，裙摆转出一圈圈彩纹。我跟着节奏晃叶子，被夸了，晃得更起劲。',
    '菇棚里暖乎乎的，采蘑菇的人手很快。我帮忙提了一会儿篮子，蘑菇还带着潮气，暖得我差点睡着。',
  ],
  minqing: [
    '宏琳厝的院子大得能跑圈，回声追着脚步响。我沿着墙根走，走到第三圈时天暗了，灯笼先亮了。',
    '粉干挂在竹架上，一排排白得发亮，风一吹就轻轻摆。我看了很久，觉得它们像在晾头发。',
  ],
  yongtai: [
    '嵩口的青石街被雨洗得发亮，水洼里漂着桂花。我走路的时候特意放慢了脚步，怕踩碎一街的倒影。',
    '青云山的瀑布声音很大，盖过所有说话。我站在旁边，什么都听不见了，倒也清净了一路。',
  ],
  pingtan: [
    '石牌洋的浪一下一下拍在礁石上，碎成白沫。我在船头坐了很久，衣服被风吹得鼓起来，像给海也鼓了一下掌。',
    '风车田的风很大，草齐刷刷倒向一个方向。我滚了三个跟头，不是故意的，是风替我按的头。',
  ],
  fuqing: [
    '石竹山的石阶很长，我在半山腰歇了三次，最后还是很想爬到顶。山顶的风把汗吹干，才发现腿已经抖了。',
    '光饼刚出炉的时候最好吃，芝麻香烫得整条街都是。我烫到了舌头，还是把最后一口咽了下去。',
  ],
};

// ---------------------------------------------------------------------------
// 普通卡池（菜总只带普通档）
// ---------------------------------------------------------------------------
export const COMMON_CARDS: CommonCardDef[] = [
  { id: 'card-n-01-yuwan', name: '鱼丸', img: 'assets/cards/card-n-01-yuwan.webp' },
  { id: 'card-n-02-rouyan', name: '肉燕', img: 'assets/cards/card-n-02-rouyan.webp' },
];

export const COMMON_CARD_BY_ID = new Map(COMMON_CARDS.map((c) => [c.id, c]));

// ---------------------------------------------------------------------------
// 家庭菜园：3 块地，种子用尘购买；成熟后收获碎片（茶桌会加成）
// ---------------------------------------------------------------------------
export const GARDEN_PLOT_COUNT = 3;

export const SEEDS: Record<SeedId, SeedDef> = {
  greens: {
    id: 'greens',
    name: '小青菜',
    growMs: 30 * 60_000,
    yieldMin: 12,
    yieldMax: 20,
    costDust: 10,
    desc: '半小时一收。',
  },
  radish: {
    id: 'radish',
    name: '白萝卜',
    growMs: 2 * 60 * 60_000,
    yieldMin: 35,
    yieldMax: 55,
    costDust: 25,
    desc: '两小时一收。',
  },
  pumpkin: {
    id: 'pumpkin',
    name: '南瓜',
    growMs: 6 * 60 * 60_000,
    yieldMin: 90,
    yieldMax: 140,
    costDust: 60,
    desc: '六小时一收。',
  },
};

export const SEED_ORDER: SeedId[] = ['greens', 'radish', 'pumpkin'];

// ---------------------------------------------------------------------------
// 家具：最多摆放 3 件，效果可叠加
// ---------------------------------------------------------------------------
export const FURNITURE_SLOTS = 3;

export const FURNITURE: Record<FurnitureId, FurnitureDef> = {
  teaTable: { id: 'teaTable', name: '小茶桌', costDust: 80, effect: '菜园收成 +20% 碎片' },
  rockingChair: { id: 'rockingChair', name: '摇椅', costDust: 120, effect: '出行时间 -10%' },
  bookshelf: { id: 'bookshelf', name: '书架', costDust: 150, effect: '明信片稀有度提升' },
  catBed: { id: 'catBed', name: '猫窝', costDust: 100, effect: '归来额外带回 20-40 尘' },
  lantern: { id: 'lantern', name: '灯笼', costDust: 60, effect: '每次店铺建设额外 +5 建设点' },
};

export const FURNITURE_ORDER: FurnitureId[] = ['teaTable', 'rockingChair', 'bookshelf', 'catBed', 'lantern'];

// ---------------------------------------------------------------------------
// 随机出行：店铺等级决定可探索范围；伞/地图提高走远的概率
// ---------------------------------------------------------------------------
export const TIER_WEIGHTS: Record<1 | 2 | 3, [number, number, number]> = {
  1: [1, 0, 0],
  2: [0.65, 0.35, 0],
  3: [0.34, 0.38, 0.28],
};

export const TRAVEL_DURATION_RANGE: Record<1 | 2 | 3, [number, number]> = {
  1: [2, 4],
  2: [3, 5],
  3: [4, 6],
};

// ---------------------------------------------------------------------------
// 数值常量
// ---------------------------------------------------------------------------
export const DAILY_TRIP_LIMIT = 2;
export const DUST_JAR_PER_MIN = 1;
export const DUST_JAR_CAP = 240;
export const BUILD_STEP = 20; // 每种建设操作 +20
export const BUILD_FRAGMENTS_COST = 10;
export const BUILD_DUST_COST = 50;

// ---------------------------------------------------------------------------
// 小灶：菜园食材做成便当，装包后改善旅途
// ---------------------------------------------------------------------------
export const MEALS: Record<MealId, MealDef> = {
  guobianhu: {
    id: 'guobianhu',
    name: '锅边糊',
    need: { greens: 1 },
    desc: '米浆沿锅边一淋，汤里再放点小青菜。',
    effectText: '轻便，回来得更快；多 1 次掉落，+10 尘 +5 碎片',
    bonusRolls: 1,
    dustBonus: 10,
    fragmentBonus: 5,
    durationFactor: 0.85,
    rangeBias: 0,
  },
  luobofan: {
    id: 'luobofan',
    name: '萝卜饭',
    need: { radish: 1, greens: 1 },
    desc: '萝卜切成小丁，和米一起焖得软软的。',
    effectText: '扎实的一餐；多 1 次掉落，+25 尘',
    bonusRolls: 1,
    dustBonus: 25,
    fragmentBonus: 0,
    durationFactor: 1,
    rangeBias: 0,
  },
  nanguatang: {
    id: 'nanguatang',
    name: '南瓜甜汤',
    need: { pumpkin: 1 },
    desc: '南瓜煮到化开，甜味是慢慢出来的。',
    effectText: '清爽，回来得稍快；+10 尘 +25 碎片',
    bonusRolls: 0,
    dustBonus: 10,
    fragmentBonus: 25,
    durationFactor: 0.9,
    rangeBias: 0,
  },
  fotiaoqiang: {
    id: 'fotiaoqiang',
    name: '佛跳墙',
    need: { greens: 1, radish: 1, pumpkin: 1 },
    desc: '分量足，走得更远也更久。',
    effectText: '分量足，走得更远也更久；多 2 次掉落，+50 尘 +30 碎片',
    bonusRolls: 2,
    dustBonus: 50,
    fragmentBonus: 30,
    durationFactor: 1.25,
    rangeBias: 0.12,
  },
};

export const MEAL_ORDER: MealId[] = ['guobianhu', 'luobofan', 'nanguatang', 'fotiaoqiang'];

export function isMealId(id: string): id is MealId {
  return id in MEALS;
}

// ---------------------------------------------------------------------------
// 动物朋友：会自己来店里串门，家具会影响谁更常来
// ---------------------------------------------------------------------------
export const FRIENDS: Record<FriendId, FriendDef> = {
  bee: {
    id: 'bee',
    name: '小蜜蜂',
    visitWeight: 1,
    sprite: 'assets/caizong-v1/friends/friend_bee.webp',
    idle: 'assets/caizong-v1/friends/friend_bee_idle.webp',
    likes: ['lantern'],
    favorite: 'nanguatang',
    favoriteLine: '这碗甜汤里的南瓜，是我见过最甜的花。',
    lines: ['你家的灯笼好亮，我绕了三圈。', '菜总不在？那我先替它看看店。', '门口那盆花开了，蜜是甜的。'],
    giftDust: [8, 18],
    giftFragments: [4, 10],
  },
  bird: {
    id: 'bird',
    name: '小黄鸡',
    visitWeight: 1,
    sprite: 'assets/caizong-v1/friends/friend_bird.webp',
    idle: 'assets/caizong-v1/friends/friend_bird_idle.webp',
    likes: ['rockingChair'],
    favorite: 'greens',
    favoriteLine: '小青菜脆脆的，像刚晒过太阳的叶子。',
    lines: ['我今天飞了很远，翅膀有点酸。', '摇椅晃起来，我就想睡一会儿。', '菜总回来前，我帮它看着门。'],
    giftDust: [9, 20],
    giftFragments: [3, 8],
  },
  butterfly: {
    id: 'butterfly',
    name: '小蝴蝶',
    visitWeight: 1,
    sprite: 'assets/caizong-v1/friends/friend_butterfly.webp',
    idle: 'assets/caizong-v1/friends/friend_butterfly_idle.webp',
    likes: ['teaTable'],
    favorite: 'tea',
    favoriteLine: '茉莉花茶很香，我绕着杯子飞了三圈。',
    lines: ['窗边的花开了，我采了一路蜜。', '茶要趁热，我也要趁风。', '菜总走路的样子，像在跳舞。'],
    giftDust: [7, 16],
    giftFragments: [5, 11],
  },
  crab: {
    id: 'crab',
    name: '小螃蟹',
    visitWeight: 0.9,
    sprite: 'assets/caizong-v1/friends/friend_crab.webp',
    idle: 'assets/caizong-v1/friends/friend_crab_idle.webp',
    likes: ['catBed'],
    favorite: 'luobofan',
    favoriteLine: '萝卜饭很扎实，我能横着走更远。',
    lines: ['我横着走，也能到门口。', '猫窝里晒着太阳，正好睡一觉。', '潮水退了，我顺路来看看你。'],
    giftDust: [10, 22],
    giftFragments: [4, 9],
  },
  frog: {
    id: 'frog',
    name: '青蛙',
    visitWeight: 0.9,
    sprite: 'assets/caizong-v1/friends/friend_frog.webp',
    idle: 'assets/caizong-v1/friends/friend_frog_idle.webp',
    likes: ['teaTable'],
    favorite: 'luobofan',
    favoriteLine: '萝卜饭很扎实，我能再跳远一点了。',
    lines: ['下雨的时候，我就在这儿坐一会儿。', '茶凉了，但我还是想喝完。', '菜总走路的样子很像在跳。'],
    giftDust: [6, 16],
    giftFragments: [5, 12],
  },
  mouse: {
    id: 'mouse',
    name: '小老鼠',
    visitWeight: 0.8,
    sprite: 'assets/caizong-v1/friends/friend_mouse.webp',
    idle: 'assets/caizong-v1/friends/friend_mouse_idle.webp',
    likes: ['catBed'],
    favorite: 'nanguatang',
    favoriteLine: '甜汤暖呼呼的，比瓜子好吃多了。',
    lines: ['猫窝里暖洋洋的，我抱着瓜子睡了一觉。', '我带了瓜子，放在桌上了。', '菜总什么时候回来呀？'],
    giftDust: [8, 20],
    giftFragments: [4, 10],
  },
  snail: {
    id: 'snail',
    name: '小蜗牛',
    visitWeight: 0.45,
    sprite: 'assets/caizong-v1/friends/friend_snail.webp',
    idle: 'assets/caizong-v1/friends/friend_snail_idle.webp',
    likes: ['rockingChair'],
    favorite: 'pumpkin',
    favoriteLine: '南瓜甜甜的，我可以慢慢啃一整天。',
    lines: ['……我到了。', '不急，等菜总回来。', '在这里坐着，时间走得很慢。'],
    giftDust: [9, 21],
    giftFragments: [4, 10],
  },
  turtle: {
    id: 'turtle',
    name: '小乌龟',
    visitWeight: 0.35,
    sprite: 'assets/caizong-v1/friends/friend_turtle.webp',
    idle: 'assets/caizong-v1/friends/friend_turtle_idle.webp',
    likes: ['catBed'],
    favorite: 'fotiaoqiang',
    favoriteLine: '这一坛子，够我讲三个故事。',
    lines: ['我走得慢，但总会到。', '猫窝里晒着太阳，正好睡一觉。', '菜总说它最好的朋友是你。'],
    giftDust: [12, 26],
    giftFragments: [6, 14],
  },
};

export const FRIEND_ORDER: FriendId[] = ['bee', 'bird', 'butterfly', 'crab', 'frog', 'mouse', 'snail', 'turtle'];

// ---------------------------------------------------------------------------
// 旅途过程文本池
// ---------------------------------------------------------------------------
export const JOURNEY_TEXTS = {
  refill: [
    { title: '路边的光饼摊', text: '卖光饼的阿姨多塞了一个，说路上饿了垫垫。' },
    { title: '茶摊续了水', text: '茶摊老板把水壶添满，还指了一条更好走的路。' },
    { title: '搭了一段顺风车', text: '送菜的三轮车捎了菜总一段，风把菜叶吹得沙沙响。' },
    { title: '阿婆的茉莉花', text: '巷口阿婆给了两朵茉莉花，说带着香就不会走丢。' },
    { title: '雨棚下歇脚', text: '在便利店门口躲了会儿雨，店员递来一张纸巾。' },
  ],
  setback: [
    { title: '突然下雨', text: '雨来得很快，菜总抱着头躲到屋檐下，还是淋湿了半边。' },
    { title: '走错了一条巷', text: '地图折反了方向，绕了一圈才回到大路上。' },
    { title: '被小狗追了两步', text: '一只小黄狗从门里冲出来，菜总跑得比平时快多了。' },
    { title: '鞋带松了', text: '停下来系了三次鞋带，耽搁了一点时间。' },
    { title: '干粮滚走了', text: '袋子没系紧，一颗饭团滚到了坡下，菜总看着它走远。' },
  ],
  sight: [
    { title: '闽江的日落', text: '江面被夕阳染成橘色，船慢慢从光里穿过去。' },
    { title: '老榕树底下', text: '一棵很大的榕树把整条街都罩住了，风从树根间穿过去。' },
    { title: '教堂的钟声', text: '钟声响了三下，菜总数了两遍，还是没数清。' },
    { title: '鱼丸店的蒸汽', text: '白汽从锅里冒出来，整条巷子都是热的味道。' },
    { title: '茉莉花田边', text: '白色的花开得很安静，菜总蹲下来闻了很久。' },
  ],
} as const;

// ---------------------------------------------------------------------------
// 成就：一次性的长期目标，解锁时直接发奖励
// ---------------------------------------------------------------------------
const countAlbums = (save: SaveData, album: PostcardDef['album']): number => {
  const all = POSTCARDS.filter((p) => p.album === album).map((p) => p.id);
  return all.filter((id) => save.postcards.includes(id)).length;
};

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'trip-1', group: '旅行', name: '第一次出门', desc: '送菜总出门 1 次。', rewardDust: 10, rewardFragments: 5, check: (s) => s.stats.trips >= 1 },
  { id: 'trip-10', group: '旅行', name: '熟门熟路', desc: '累计出门 10 次。', rewardDust: 40, rewardFragments: 20, check: (s) => s.stats.trips >= 10 },
  { id: 'trip-50', group: '旅行', name: '老旅伴', desc: '累计出门 50 次。', rewardDust: 160, rewardFragments: 80, check: (s) => s.stats.trips >= 50 },
  { id: 'postcard-1', group: '收藏', name: '第一张明信片', desc: '收到第一张明信片。', rewardDust: 15, rewardFragments: 8, check: (s) => s.postcards.length >= 1 },
  { id: 'postcard-10', group: '收藏', name: '十张风景', desc: '收集 10 张明信片。', rewardDust: 50, rewardFragments: 25, check: (s) => s.postcards.length >= 10 },
  { id: 'postcard-30', group: '收藏', name: '纸上福州', desc: '收集 30 张明信片。', rewardDust: 150, rewardFragments: 70, check: (s) => s.postcards.length >= 30 },
  { id: 'album-architecture', group: '收藏', name: '建筑册集齐', desc: '集齐建筑册的全部明信片。', rewardDust: 200, rewardFragments: 100, check: (s) => countAlbums(s, 'architecture') === POSTCARDS.filter((p) => p.album === 'architecture').length },
  { id: 'album-taste', group: '收藏', name: '味道册集齐', desc: '集齐味道册的全部明信片。', rewardDust: 200, rewardFragments: 100, check: (s) => countAlbums(s, 'taste') === POSTCARDS.filter((p) => p.album === 'taste').length },
  { id: 'postcard-ssr', group: '收藏', name: '稀有一页', desc: '获得第一张 SSR 或 UR 明信片。', rewardDust: 80, rewardFragments: 40, check: (s) => s.postcards.some((id) => ['SSR', 'UR'].includes(POSTCARD_BY_ID.get(id)?.rarity ?? '')) },
  { id: 'harvest-1', group: '菜园', name: '第一茬菜', desc: '在菜园收获 1 次。', rewardDust: 10, rewardFragments: 5, check: (s) => s.stats.harvests >= 1 },
  { id: 'harvest-20', group: '菜园', name: '会种菜的人', desc: '累计收获 20 次。', rewardDust: 60, rewardFragments: 30, check: (s) => s.stats.harvests >= 20 },
  { id: 'meal-1', group: '菜园', name: '开小灶', desc: '做出第一份便当。', rewardDust: 10, rewardFragments: 5, check: (s) => s.stats.meals >= 1 },
  { id: 'meal-10', group: '菜园', name: '厨房常客', desc: '累计做 10 份便当。', rewardDust: 60, rewardFragments: 30, check: (s) => s.stats.meals >= 10 },
  { id: 'furniture-3', group: '家', name: '像样的家', desc: '拥有 3 件家具。', rewardDust: 30, rewardFragments: 15, check: (s) => s.furniture.owned.length >= 3 },
  { id: 'furniture-all', group: '家', name: '都摆得下', desc: '拥有全部 5 件家具。', rewardDust: 100, rewardFragments: 50, check: (s) => s.furniture.owned.length >= FURNITURE_ORDER.length },
  { id: 'visitor-1', group: '家', name: '有客上门', desc: '第一次接待来串门的动物朋友。', rewardDust: 15, rewardFragments: 8, check: (s) => s.stats.visits >= 1 },
  { id: 'visitor-5', group: '家', name: '朋友很多', desc: '见过 5 位不同的动物朋友。', rewardDust: 80, rewardFragments: 40, check: (s) => Object.values(s.friends).filter((n) => n > 0).length >= 5 },
  { id: 'gift-1', group: '家', name: '一点心意', desc: '收到访客留下的礼物。', rewardDust: 10, rewardFragments: 5, check: (s) => s.stats.gifts >= 1 },
  { id: 'feed-3', group: '家', name: '留客吃饭', desc: '招待来访的朋友 3 次。', rewardDust: 25, rewardFragments: 12, check: (s) => s.stats.feeds >= 3 },
  { id: 'shop-2', group: '家', name: '店变大了', desc: '店铺升到 Lv2。', rewardDust: 60, rewardFragments: 30, check: (s) => s.shopLevel >= 2 },
  { id: 'shop-3', group: '家', name: '老街地标', desc: '店铺升到 Lv3。', rewardDust: 200, rewardFragments: 100, check: (s) => s.shopLevel >= 3 },
  { id: 'dust-1000', group: '家', name: '攒了一罐', desc: '累计获得 1000 尘。', rewardDust: 0, rewardFragments: 60, check: (s) => s.stats.dust >= 1000 },
  { id: 'special-1', group: '旅行', name: '误入奇境', desc: '第一次前往隐藏地点。', rewardDust: 40, rewardFragments: 20, check: (s) => (s.stats.hiddenTrips ?? 0) >= 1 },
  { id: 'special-postcards', group: '收藏', name: '奇遇明信片', desc: '集齐一个隐藏地点的全部明信片。', rewardDust: 120, rewardFragments: 60, check: (s) => SPECIAL_POSTCARDS.length > 0 && SPECIAL_POSTCARDS.every((p) => s.postcards.includes(p.id)) },
  { id: 'special-notes', group: '收藏', name: '船坞旧事', desc: '集齐一个隐藏地点的全部笔记。', rewardDust: 80, rewardFragments: 40, check: (s) => SPECIAL_NOTES.length > 0 && SPECIAL_NOTES.every((n) => (s.specialNotes ?? []).includes(n.id)) },
];
