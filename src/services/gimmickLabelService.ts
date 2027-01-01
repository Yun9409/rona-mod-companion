import type {
  BuiltInMoodKey,
  CompanionLlmRuntime,
  GimmickKeyTxtEntry,
  Live2dExpressionEntry,
  Live2dMoodBinding,
  Live2dQuickAction,
} from '../types/companion.ts';

/**
 * Curated offline dictionary for VTuber / Live2D expressions, gestures, outfits,
 * animal parts, props, visual effects, and toggle controls across Chinese
 * (Simplified/Traditional), Japanese, English, and standalone symbols.
 * Longest phrases are matched first during translation.
 */
export const OFFLINE_GIMMICK_DICTIONARY: ReadonlyArray<readonly [string, string]> = [
  // Multi-character Chinese phrases (longest first)
  ['正常手关闭', '기본 손 끄기'],
  ['正常手打开', '기본 손 켜기'],
  ['长发关闭', '긴 머리 끄기'],
  ['长发打开', '긴 머리 켜기'],
  ['短发关闭', '짧은 머리 끄기'],
  ['短发打开', '짧은 머리 켜기'],
  ['外套关闭', '겉옷 끄기'],
  ['外套打开', '겉옷 켜기'],
  ['水印关闭', '워터마크 끄기'],
  ['水印打开', '워터마크 켜기'],
  ['发饰关闭', '머리 장식 끄기'],
  ['发饰打开', '머리 장식 켜기'],
  ['发饰开关', '머리 장식 전환'],
  ['猫耳关闭', '고양이 귀 끄기'],
  ['猫耳打开', '고양이 귀 켜기'],
  ['猫耳开关', '고양이 귀 전환'],
  ['兔耳关闭', '토끼 귀 끄기'],
  ['兔耳打开', '토끼 귀 켜기'],
  ['兔耳开关', '토끼 귀 전환'],
  ['翅膀关闭', '날개 끄기'],
  ['翅膀打开', '날개 켜기'],
  ['翅膀开关', '날개 전환'],
  ['尾巴关闭', '꼬리 끄기'],
  ['尾巴打开', '꼬리 켜기'],
  ['尾巴开关', '꼬리 전환'],
  ['光环关闭', '헤일로 끄기'],
  ['光环打开', '헤일로 켜기'],
  ['光环开关', '헤일로 전환'],
  ['眼镜关闭', '안경 끄기'],
  ['眼镜打开', '안경 켜기'],
  ['眼镜开关', '안경 전환'],
  ['手势游戏机', '손짓 게임기'],
  ['手势拿电话', '손짓 전화 들기'],
  ['手势举手', '손짓 손 들기'],
  ['手势棉花棒', '손짓 면봉'],
  ['天使翅膀', '천사 날개'],
  ['恶魔翅膀', '악마 날개'],
  ['天使光环', '천사 헤일로'],
  ['瞳孔缩小', '동공 축소'],
  ['瞳孔放大', '동공 확대'],
  ['竖大拇指', '엄지 척'],
  ['眼部高光', '눈 하이라이트'],
  ['去除高光', '눈 하이라이트 끄기'],
  ['取消高光', '눈 하이라이트 끄기'],
  ['拿电话', '전화 들기'],
  ['打电话', '전화하기'],
  ['游戏机', '게임기'],
  ['棉花棒', '면봉'],
  ['剪刀手', '브이 손짓'],
  ['双马尾', '트윈테일'],
  ['单马尾', '포니테일'],
  ['高马尾', '하이 포니테일'],
  ['低马尾', '로우 포니테일'],
  ['麻花辫', '땋은 머리'],
  ['丸子头', '만두 머리'],
  ['星星眼', '별 눈'],
  ['爱心眼', '하트 눈'],
  ['蚊香眼', '빙글 눈'],
  ['死鱼眼', '동태 눈'],
  ['豆豆眼', '콩 눈'],
  ['钻石眼', '다이아 눈'],
  ['眼高光', '눈 하이라이트'],
  ['去高光', '하이라이트 끄기'],
  ['无高光', '하이라이트 없음'],
  ['异色瞳', '오드아이'],
  ['气鼓鼓', '볼 부풀리기'],
  ['吐舌头', '혀 내밀기'],
  ['咬手指', '손가락 깨물기'],
  ['麦克风', '마이크'],
  ['蝴蝶结', '리본'],
  ['贝雷帽', '베레모'],
  ['巫师帽', '마녀 모자'],
  ['水手服', '세일러복'],
  ['连衣裙', '원피스'],
  ['女仆装', '메이드복'],
  ['运动服', '체육복'],
  ['创可贴', '반창고'],
  ['单片眼镜', '모노클'],
  ['棒棒糖', '막대사탕'],
  ['冰淇淋', '아이스크림'],
  ['数位板', '타블렛'],
  ['笔记本', '노트북'],
  ['魔法棒', '마법봉'],
  ['恶魔角', '악마 뿔'],
  ['精灵耳', '엘프 귀'],
  ['小恶魔', '소악마'],
  ['白眼', '흰자'],
  ['猫嘴', '고양이 입'],
  ['歪嘴', '비뚤어진 입'],
  ['抿嘴', '입 다물기'],
  ['虎牙', '송곳니'],
  ['露齿', '이 보이기'],
  ['口水', '침 흘리기'],
  ['高光', '하이라이트'],
  ['猫耳开', '고양이 귀 켜기'],
  ['猫耳关', '고양이 귀 끄기'],
  ['兔耳开', '토끼 귀 켜기'],
  ['兔耳关', '토끼 귀 끄기'],
  ['关闭', '끄기'],
  ['打开', '켜기'],
  ['开启', '켜기'],
  ['开关', '전환'],
  ['切换', '전환'],
  ['隐藏', '숨기기'],
  ['显示', '표시'],
  ['消失', '숨기기'],
  ['出现', '표시'],
  ['脱掉', '벗기'],
  ['穿上', '입기'],
  ['摘下', '벗기'],
  ['戴上', '쓰기'],
  ['去除', '제거'],
  ['移除', '제거'],
  ['重置', '초기화'],
  ['恢复', '복귀'],
  ['还原', '복귀'],
  ['复原', '복귀'],
  ['默认', '기본'],
  ['正常', '기본'],
  ['普通', '기본'],
  ['原版', '기본'],
  ['放大', '크게'],
  ['缩小', '작게'],
  ['变大', '크게'],
  ['变小', '작게'],
  ['大小', '크기'],
  ['尺寸', '크기'],
  ['缩放', '크기 조절'],
  ['换色', '색상 변경'],
  ['变色', '색상 변경'],
  ['透明', '투명'],
  ['半透明', '반투명'],
  ['水印', '워터마크'],
  ['签名', '서명'],
  ['外套', '겉옷'],
  ['大衣', '코트'],
  ['风衣', '트렌치코트'],
  ['夹克', '재킷'],
  ['西装', '정장'],
  ['卫衣', '후드티'],
  ['毛衣', '스웨터'],
  ['针织衫', '니트'],
  ['衬衫', '셔츠'],
  ['衬衣', '셔츠'],
  ['裙子', '치마'],
  ['礼服', '드레스'],
  ['旗袍', '치파오'],
  ['和服', '기모노'],
  ['衣服', '의상'],
  ['服装', '의상'],
  ['服饰', '의상'],
  ['换装', '의상 변경'],
  ['校服', '교복'],
  ['制服', '제복'],
  ['睡衣', '잠옷'],
  ['泳装', '수영복'],
  ['女仆', '메이드'],
  ['围裙', '앞치마'],
  ['披风', '망토'],
  ['斗篷', '망토'],
  ['手套', '장갑'],
  ['丝袜', '스타킹'],
  ['袜子', '양말'],
  ['发饰', '머리 장식'],
  ['头饰', '머리 장식'],
  ['发卡', '머리핀'],
  ['发夹', '머리핀'],
  ['发箍', '머리띠'],
  ['发带', '헤어밴드'],
  ['头纱', '베일'],
  ['围巾', '목도리'],
  ['领结', '나비넥타이'],
  ['领带', '넥타이'],
  ['丝带', '리본'],
  ['帽子', '모자'],
  ['皇冠', '왕관'],
  ['王冠', '왕관'],
  ['眼镜', '안경'],
  ['墨镜', '선글라스'],
  ['口罩', '마스크'],
  ['眼罩', '안대'],
  ['耳机', '헤드폰'],
  ['耳麦', '헤드셋'],
  ['耳环', '귀걸이'],
  ['项链', '목걸이'],
  ['项圈', '초커'],
  ['颈环', '초커'],
  ['铃铛', '방울'],
  ['胸针', '브로치'],
  ['徽章', '배지'],
  ['背包', '백팩'],
  ['书包', '가방'],
  ['装饰', '장식'],
  ['猫耳', '고양이 귀'],
  ['兔耳', '토끼 귀'],
  ['狐耳', '여우 귀'],
  ['狗耳', '강아지 귀'],
  ['狼耳', '늑대 귀'],
  ['熊耳', '곰 귀'],
  ['兽耳', '동물 귀'],
  ['耳朵', '귀'],
  ['猫尾', '고양이 꼬리'],
  ['狐尾', '여우 꼬리'],
  ['兔尾', '토끼 꼬리'],
  ['恶魔尾', '악마 꼬리'],
  ['尾巴', '꼬리'],
  ['翅膀', '날개'],
  ['羽翼', '날개'],
  ['光环', '헤일로'],
  ['羊角', '양 뿔'],
  ['龙角', '용 뿔'],
  ['鹿角', '사슴 뿔'],
  ['呆毛', '바보털'],
  ['长发', '긴 머리'],
  ['短发', '짧은 머리'],
  ['马尾', '포니테일'],
  ['卷发', '곱슬 머리'],
  ['直发', '생머리'],
  ['披发', '푼 머리'],
  ['散发', '푼 머리'],
  ['盘发', '올림머리'],
  ['刘海', '앞머리'],
  ['鬓角', '옆머리'],
  ['后发', '뒷머리'],
  ['挑染', '브릿지'],
  ['头发', '머리'],
  ['发型', '헤어'],
  ['哭泣', '울기'],
  ['大哭', '펑펑 울기'],
  ['流泪', '눈물'],
  ['哭哭', '울기'],
  ['泪眼', '눈물 눈'],
  ['泪目', '눈물 글썽'],
  ['委屈', '서운함'],
  ['伤心', '슬픔'],
  ['难过', '슬픔'],
  ['生气', '화남'],
  ['愤怒', '분노'],
  ['鼓嘴', '볼 부풀리기'],
  ['嘟嘴', '입 삐죽'],
  ['傲娇', '새침함'],
  ['鄙视', '경멸'],
  ['嫌弃', '질색'],
  ['脸红', '볼 붉히기'],
  ['害羞', '수줍음'],
  ['红晕', '홍조'],
  ['腮红', '볼터치'],
  ['开心', '기쁨'],
  ['高兴', '기쁨'],
  ['快乐', '기쁨'],
  ['兴奋', '신남'],
  ['期待', '기대'],
  ['得意', '으쓱함'],
  ['微笑', '미소'],
  ['苦笑', '쓴웃음'],
  ['坏笑', '장난스런 미소'],
  ['邪笑', '짓궂은 미소'],
  ['笑脸', '웃는 얼굴'],
  ['大笑', '활짝 웃기'],
  ['惊讶', '놀람'],
  ['惊吓', '깜짝 놀람'],
  ['震惊', '깜짝 놀람'],
  ['吃惊', '놀람'],
  ['惊恐', '놀람'],
  ['害怕', '두려움'],
  ['恐惧', '두려움'],
  ['慌张', '당황'],
  ['疑惑', '의아함'],
  ['困惑', '곤란함'],
  ['思考', '생각 중'],
  ['认真', '진지함'],
  ['无语', '할 말 없음'],
  ['沉默', '침묵'],
  ['叹气', '한숨'],
  ['流汗', '식은땀'],
  ['汗颜', '식은땀'],
  ['黑脸', '어두운 표정'],
  ['黑化', '어두운 표정'],
  ['阴沉', '침울함'],
  ['病娇', '집착 표정'],
  ['阴影', '그림자'],
  ['眩晕', '어지러움'],
  ['眯眼', '실눈'],
  ['闭眼', '눈 감기'],
  ['睁眼', '눈 뜨기'],
  ['眨眼', '윙크'],
  ['吐舌', '혀 내밀기'],
  ['张嘴', '입 벌리기'],
  ['咬唇', '입술 깨물기'],
  ['睡觉', '잠자기'],
  ['发呆', '멍함'],
  ['呆滞', '멍함'],
  ['手势', '손짓'],
  ['举手', '손 들기'],
  ['挥手', '손 흔들기'],
  ['招手', '손 흔들기'],
  ['托腮', '턱 괴기'],
  ['托脸', '볼 감싸기'],
  ['捂嘴', '입 가리기'],
  ['捂脸', '얼굴 가리기'],
  ['叉腰', '허리에 손'],
  ['抱胸', '팔짱 끼기'],
  ['点赞', '좋아요'],
  ['比心', '손하트'],
  ['比耶', '브이'],
  ['捏脸', '볼 꼬집기'],
  ['摸头', '머리 쓰다듬기'],
  ['握拳', '주먹 쥐기'],
  ['祈祷', '기도'],
  ['鼓掌', '박수'],
  ['双手', '양손'],
  ['左手', '왼손'],
  ['右手', '오른손'],
  ['键盘', '키보드'],
  ['鼠标', '마우스'],
  ['电话', '전화'],
  ['手机', '휴대폰'],
  ['手柄', '게임패드'],
  ['话筒', '마이크'],
  ['吉他', '기타'],
  ['相机', '카메라'],
  ['画板', '화판'],
  ['咖啡', '커피'],
  ['奶茶', '밀크티'],
  ['茶杯', '찻잔'],
  ['水杯', '물컵'],
  ['杯子', '컵'],
  ['饮料', '음료'],
  ['蛋糕', '케이크'],
  ['饼干', '쿠키'],
  ['苹果', '사과'],
  ['画笔', '붓'],
  ['钢笔', '펜'],
  ['书本', '책'],
  ['抱枕', '쿠션'],
  ['玩偶', '인형'],
  ['娃娃', '인형'],
  ['猫咪', '고양이'],
  ['小猫', '아기 고양이'],
  ['小狗', '강아지'],
  ['宠物', '반려동물'],
  ['雨伞', '우산'],
  ['扇子', '부채'],
  ['鲜花', '꽃'],
  ['玫瑰', '장미'],
  ['气球', '풍선'],
  ['法杖', '지팡이'],
  ['盾牌', '방패'],
  ['道具', '소품'],
  ['表情', '표정'],
  ['动作', '모션'],
  ['背景', '배경'],
  ['边框', '테두리'],
  ['发光', '발광'],
  ['闪光', '반짝임'],
  ['闪烁', '반짝임'],
  ['粒子', '파티클'],
  ['特效', '이펙트'],
  ['滤镜', '필터'],
  ['暗化', '어둡게'],
  ['变暗', '어둡게'],
  ['变亮', '밝게'],
  ['爱心', '하트'],
  ['星星', '별'],
  ['花瓣', '꽃잎'],
  ['雪花', '눈송이'],
  ['雨滴', '빗방울'],
  ['火焰', '불꽃'],
  ['闪电', '번개'],
  ['气泡', '거품'],
  ['烟雾', '연기'],
  // Traditional Chinese variants
  ['關閉', '끄기'],
  ['打開', '켜기'],
  ['開啟', '켜기'],
  ['開關', '전환'],
  ['切換', '전환'],
  ['隱藏', '숨기기'],
  ['顯示', '표시'],
  ['重置', '초기화'],
  ['恢復', '복귀'],
  ['默認', '기본'],
  ['長髮', '긴 머리'],
  ['短髮', '짧은 머리'],
  ['雙馬尾', '트윈테일'],
  ['髮飾', '머리 장식'],
  ['頭飾', '머리 장식'],
  ['臉紅', '볼 붉히기'],
  ['紅暈', '홍조'],
  ['生氣', '화남'],
  ['憤怒', '분노'],
  ['驚訝', '놀람'],
  ['震驚', '깜짝 놀람'],
  ['開心', '기쁨'],
  ['高興', '기쁨'],
  ['難過', '슬픔'],
  ['傷心', '슬픔'],
  ['流淚', '눈물'],
  ['淚眼', '눈물 눈'],
  ['手勢', '손짓'],
  ['舉手', '손 들기'],
  ['揮手', '손 흔들기'],
  ['遊戲機', '게임기'],
  ['電話', '전화'],
  ['手機', '휴대폰'],
  ['麥克風', '마이크'],
  ['眼鏡', '안경'],
  ['貓耳', '고양이 귀'],
  ['兔耳', '토끼 귀'],
  ['翅膀', '날개'],
  ['光環', '헤일로'],
  ['愛心眼', '하트 눈'],
  ['星星眼', '별 눈'],
  ['愛心', '하트'],
  ['濾鏡', '필터'],
  ['變大', '크게'],
  ['變小', '작게'],
  // Japanese terms
  ['ハイライトオフ', '눈 하이라이트 끄기'],
  ['ハイライト', '눈 하이라이트'],
  ['ウインク', '윙크'],
  ['メガネ', '안경'],
  ['眼鏡', '안경'],
  ['サングラス', '선글라스'],
  ['マスク', '마스크'],
  ['眼帯', '안대'],
  ['ヘッドホン', '헤드폰'],
  ['リボン', '리본'],
  ['ジャケット', '재킷'],
  ['コート', '코트'],
  ['フード', '후드'],
  ['パーカー', '후드티'],
  ['制服', '교복'],
  ['ドレス', '드레스'],
  ['メイド', '메이드'],
  ['マイク', '마이크'],
  ['スマホ', '휴대폰'],
  ['ゲーム機', '게임기'],
  ['コーヒー', '커피'],
  ['オフ', '끄기'],
  ['オン', '켜기'],
  ['切替', '전환'],
  ['切り替え', '전환'],
  ['非表示', '숨기기'],
  ['表示', '표시'],
  ['リセット', '초기화'],
  ['赤面', '볼 붉히기'],
  ['照れ', '수줍음'],
  ['笑顔', '미소'],
  ['喜び', '기쁨'],
  ['怒り', '화남'],
  ['悲しみ', '슬픔'],
  ['泣き', '울기'],
  ['驚き', '놀람'],
  ['ジト目', '째려보기'],
  ['ぐるぐる目', '빙글 눈'],
  ['青ざめ', '창백함'],
  ['涙目', '눈물 눈'],
  ['星目', '별 눈'],
  ['ハート目', '하트 눈'],
  ['キラキラ', '반짝임'],
  ['エフェクト', '이펙트'],
  ['猫耳', '고양이 귀'],
  ['うさ耳', '토끼 귀'],
  ['ケモ耳', '동물 귀'],
  ['天使の輪', '헤일로'],
  ['翼', '날개'],
  ['長髪', '긴 머리'],
  ['短髪', '짧은 머리'],
  ['ツインテール', '트윈테일'],
  ['ポニーテール', '포니테일'],
  ['上着', '겉옷'],
  ['衣装', '의상'],
  ['尻尾', '꼬리'],
  ['通常', '기본'],
  ['デフォルト', '기본'],
  ['バイバイ', '손 흔들기'],
  ['ピース', '브이'],
  // Single CJK characters (matched after all multi-char phrases)
  ['手', '손'],
  ['笑', '웃음'],
  ['哭', '울기'],
  ['泪', '눈물'],
  ['涙', '눈물'],
  ['怒', '화남'],
  ['惊', '놀람'],
  ['驚', '놀람'],
  ['汗', '땀'],
  ['困', '졸림'],
  ['睡', '잠자기'],
  ['呆', '멍함'],
  ['晕', '어지러움'],
  ['角', '뿔'],
  ['伞', '우산'],
  ['笔', '펜'],
  ['书', '책'],
  ['剑', '검'],
  ['刀', '칼'],
  ['枪', '총'],
  ['花', '꽃'],
  ['翼', '날개'],
  ['羽', '날개'],
  ['尾', '꼬리'],
  ['耳', '귀'],
  ['髪', '머리'],
  ['发', '머리'],
  ['开', '켜기'],
  ['关', '끄기'],
  ['開', '켜기'],
  ['關', '끄기'],
  ['大', '크게'],
  ['小', '작게'],
];

const ENGLISH_GIMMICK_DICTIONARY: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bwatermark\b/gi, '워터마크'],
  [/\blong\s+hair\b/gi, '긴 머리'],
  [/\bshort\s+hair\b/gi, '짧은 머리'],
  [/\bcat\s+ears?\b/gi, '고양이 귀'],
  [/\bbunny\s+ears?\b/gi, '토끼 귀'],
  [/\brabbit\s+ears?\b/gi, '토끼 귀'],
  [/\bfox\s+ears?\b/gi, '여우 귀'],
  [/\bwolf\s+ears?\b/gi, '늑대 귀'],
  [/\bdog\s+ears?\b/gi, '강아지 귀'],
  [/\belf\s+ears?\b/gi, '엘프 귀'],
  [/\bstar\s+eyes?\b/gi, '별 눈'],
  [/\bheart\s+eyes?\b/gi, '하트 눈'],
  [/\bspiral\s+eyes?\b/gi, '빙글 눈'],
  [/\bcat\s+mouth\b/gi, '고양이 입'],
  [/\beye\s+highlight\b/gi, '눈 하이라이트'],
  [/\bhand\s+gesture\b/gi, '손짓'],
  [/\bnormal\s+hand\b/gi, '기본 손'],
  [/\bnormal\s+arm\b/gi, '기본 팔'],
  [/\bturn\s+off\b/gi, '끄기'],
  [/\bturn\s+on\b/gi, '켜기'],
  [/\bgamepad\b/gi, '게임기'],
  [/\bcontroller\b/gi, '게임패드'],
  [/\bkeyboard\b/gi, '키보드'],
  [/\bphone\b/gi, '전화'],
  [/\bsunglasses\b/gi, '선글라스'],
  [/\bglasses\b/gi, '안경'],
  [/\bheadphones?\b/gi, '헤드폰'],
  [/\beyepatch\b/gi, '안대'],
  [/\bmask\b/gi, '마스크'],
  [/\bbandaid\b/gi, '반창고'],
  [/\bcoat\b/gi, '겉옷'],
  [/\bjacket\b/gi, '재킷'],
  [/\bhoodie\b/gi, '후드티'],
  [/\bsweater\b/gi, '스웨터'],
  [/\bshirt\b/gi, '셔츠'],
  [/\bdress\b/gi, '드레스'],
  [/\bskirt\b/gi, '치마'],
  [/\buniform\b/gi, '교복'],
  [/\bmaid\b/gi, '메이드'],
  [/\bkimono\b/gi, '기모노'],
  [/\bpajamas?\b/gi, '잠옷'],
  [/\bapron\b/gi, '앞치마'],
  [/\bcape\b/gi, '망토'],
  [/\bscarf\b/gi, '목도리'],
  [/\bchoker\b/gi, '초커'],
  [/\bbowtie\b/gi, '나비넥타이'],
  [/\bnecklace\b/gi, '목걸이'],
  [/\bearrings?\b/gi, '귀걸이'],
  [/\bgloves?\b/gi, '장갑'],
  [/\bcrown\b/gi, '왕관'],
  [/\bberet\b/gi, '베레모'],
  [/\bveil\b/gi, '베일'],
  [/\bhat\b/gi, '모자'],
  [/\bribbon\b/gi, '리본'],
  [/\bwings?\b/gi, '날개'],
  [/\btail\b/gi, '꼬리'],
  [/\bhalo\b/gi, '헤일로'],
  [/\bhorns?\b/gi, '뿔'],
  [/\bahoge\b/gi, '바보털'],
  [/\btwintails?\b/gi, '트윈테일'],
  [/\bponytail\b/gi, '포니테일'],
  [/\bbangs\b/gi, '앞머리'],
  [/\boutfit\b/gi, '의상'],
  [/\baccessory\b/gi, '장식'],
  [/\bmic(?:rophone)?\b/gi, '마이크'],
  [/\bcoffee\b/gi, '커피'],
  [/\bboba\b/gi, '밀크티'],
  [/\btea\b/gi, '차'],
  [/\blollipop\b/gi, '막대사탕'],
  [/\bumbrella\b/gi, '우산'],
  [/\bflower\b/gi, '꽃'],
  [/\bplushie\b/gi, '인형'],
  [/\bpillow\b/gi, '쿠션'],
  [/\bpet\b/gi, '반려동물'],
  [/\bcat\b/gi, '고양이'],
  [/\bwand\b/gi, '마법봉'],
  [/\bsword\b/gi, '검'],
  [/\bblush\b/gi, '볼 붉히기'],
  [/\bshy\b/gi, '수줍음'],
  [/\bhappy\b/gi, '기쁨'],
  [/\bsmile\b/gi, '미소'],
  [/\bsmug\b/gi, '으쓱함'],
  [/\byandere\b/gi, '집착 표정'],
  [/\bsad\b/gi, '슬픔'],
  [/\bcry(?:ing)?\b/gi, '울기'],
  [/\btears?\b/gi, '눈물'],
  [/\bteary\b/gi, '눈물 글썽'],
  [/\bangry\b/gi, '화남'],
  [/\bmad\b/gi, '화남'],
  [/\bpout\b/gi, '삐짐'],
  [/\bsurprised?\b/gi, '놀람'],
  [/\bshock(?:ed)?\b/gi, '깜짝 놀람'],
  [/\bwink\b/gi, '윙크'],
  [/\btongue\b/gi, '혀 내밀기'],
  [/\bfang\b/gi, '송곳니'],
  [/\bdrool\b/gi, '침 흘리기'],
  [/\bsweat\b/gi, '땀'],
  [/\bdizzy\b/gi, '어지러움'],
  [/\bdaze\b/gi, '멍함'],
  [/\bsleep(?:ing|y)?\b/gi, '잠자기'],
  [/\bhighlight\b/gi, '하이라이트'],
  [/\bpupil\b/gi, '동공'],
  [/\bsparkle\b/gi, '반짝임'],
  [/\bglow\b/gi, '발광'],
  [/\beffect\b/gi, '이펙트'],
  [/\bparticle\b/gi, '파티클'],
  [/\bfilter\b/gi, '필터'],
  [/\bshadow\b/gi, '그림자'],
  [/\bgloom\b/gi, '어두운 표정'],
  [/\bdark\b/gi, '어두움'],
  [/\bbigger\b/gi, '크게'],
  [/\bsmaller\b/gi, '작게'],
  [/\bsize\b/gi, '크기'],
  [/\bscale\b/gi, '크기 조절'],
  [/\bzoom\b/gi, '확대'],
  [/\bneutral\b/gi, '기본'],
  [/\bdefault\b/gi, '기본'],
  [/\bnormal\b/gi, '기본'],
  [/\breset\b/gi, '초기화'],
  [/\brestore\b/gi, '복귀'],
  [/\bremove\b/gi, '제거'],
  [/\btoggle\b/gi, '전환'],
  [/\bswitch\b/gi, '전환'],
  [/\bhide\b/gi, '숨기기'],
  [/\bshow\b/gi, '표시'],
  [/\bclose\b/gi, '끄기'],
  [/\bopen\b/gi, '켜기'],
  [/\boff\b/gi, '끄기'],
  [/\bon\b/gi, '켜기'],
  [/\bhand(?:s)?\b/gi, '손'],
  [/\bhair\b/gi, '머리'],
  [/\bwave\b/gi, '손 흔들기'],
  [/\bheart\b/gi, '하트'],
  [/\bstar\b/gi, '별'],
];

const STANDALONE_SYMBOL_TRANSLATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^[!！❗❕]+$/, '느낌표'],
  [/^[?？❓❔]+$/, '물음표'],
  [/^[♥❤♡💕💖💗💓💘]+$/u, '하트'],
  [/^[★☆⭐]+$/u, '별'],
  [/^[✨🌟]+$/u, '반짝임'],
  [/^[💢]+$/u, '화남 표시'],
  [/^[💧💦]+$/u, '식은땀'],
  [/^[🎵🎶]+$/u, '음표'],
  [/^[💤]+$/u, '졸림'],
];

const INLINE_SYMBOL_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ['♥', '하트'],
  ['❤', '하트'],
  ['♡', '하트'],
  ['★', '별'],
  ['☆', '별'],
  ['⭐', '별'],
  ['✨', '반짝임'],
  ['💢', '화남 표시'],
  ['💧', '식은땀'],
  ['💦', '식은땀'],
  ['🎵', '음표'],
  ['🎶', '음표'],
  ['💤', '졸림'],
];

const SORTED_CJK_DICT = [...OFFLINE_GIMMICK_DICTIONARY].sort((a, b) => b[0].length - a[0].length);

const PURE_KEY_CODE_RE =
  /^(?:[a-z]|f1[0-2]|f[1-9]|n\d|num\d|numpad\d|keypad\d|alpha\d|\d{1,2}|lt|rt|mt|leftmousebutton|rightmousebutton|middlemousebutton)$/i;

const HANGUL_RE = /[가-힣]/;
const UNTRANSLATED_CJK_KANA_RE =
  /[\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF66-\uFF9F]/;
const UNTRANSLATED_LATIN_WORD_RE = /[A-Za-z]{2,}/;

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Removes unnecessary parentheses and forbidden technical terms from UI display labels.
 */
export function sanitizeGimmickDisplayLabel(raw: string): string {
  const cleaned = raw
    .replace(/[()（）[\]【】]/g, ' ')
    .replace(/\b(OTA|카트리지|슬롯|백엔드|프론트엔드|본체|내장|분리\s*모듈)\b/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Translates a Live2D expression/parameter label to concise Korean using the built-in
 * offline dictionary (zero network or LLM dependency).
 */
export function translateGimmickLabelOffline(rawLabel: string): string {
  const trimmed = rawLabel
    .replace(/\.(exp3|motion3)\.json$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!trimmed) return '';

  // Translate standalone symbol descriptions (`！`, `?`, `♥`, `★`, etc.) cleanly
  for (const [re, label] of STANDALONE_SYMBOL_TRANSLATIONS) {
    if (re.test(trimmed)) return label;
  }

  // Keep pure short key codes like F1..F12, N0..N9, A..Z, LT, RT untouched
  if (/^(?:[A-Z]{1,2}|F\d{1,2}|N\d|\d{1,2})$/i.test(trimmed)) {
    return trimmed;
  }

  let working = trimmed;

  // Apply CJK phrase replacements with spacing boundaries so compound Korean words stay readable
  for (const [src, dst] of SORTED_CJK_DICT) {
    if (working.includes(src)) {
      working = working.split(src).join(` ${dst} `);
    }
  }

  // Apply English word-boundary replacements
  for (const [re, dst] of ENGLISH_GIMMICK_DICTIONARY) {
    working = working.replace(re, ` ${dst} `);
  }

  // Replace inline expressive symbols embedded in labels (e.g. `脸红♥` -> `볼 붉히기 하트`)
  for (const [sym, dst] of INLINE_SYMBOL_REPLACEMENTS) {
    if (working.includes(sym)) {
      working = working.split(sym).join(` ${dst} `);
    }
  }

  const normalized = sanitizeGimmickDisplayLabel(working);
  if (!normalized || UNTRANSLATED_CJK_KANA_RE.test(normalized)) {
    return trimmed;
  }
  return normalized;
}

function normalizeModifierToken(low: string): string | null {
  if (
    low === 'ctrl' ||
    low === 'control' ||
    low === 'leftcontrol' ||
    low === 'rightcontrol' ||
    low === 'lctrl' ||
    low === 'rctrl'
  ) {
    return 'ctrl';
  }
  if (
    low === 'alt' ||
    low === 'leftalt' ||
    low === 'rightalt' ||
    low === 'lalt' ||
    low === 'ralt'
  ) {
    return 'alt';
  }
  if (
    low === 'shift' ||
    low === 'leftshift' ||
    low === 'rightshift' ||
    low === 'lshift' ||
    low === 'rshift'
  ) {
    return 'shift';
  }
  if (
    low === 'cmd' ||
    low === 'command' ||
    low === 'leftcommand' ||
    low === 'rightcommand' ||
    low === 'meta' ||
    low === 'leftmeta' ||
    low === 'rightmeta' ||
    low === 'win' ||
    low === 'super'
  ) {
    return 'meta';
  }
  return null;
}

function normalizeKeyToken(rawToken: string): string {
  const low = rawToken.trim().toLowerCase();
  if (!low || low === 'none') return '';
  if (/^(?:numpad|keypad|num)(\d)$/.test(low)) {
    return `n${low.slice(-1)}`;
  }
  if (/^(?:小键盘|숫자패드)(\d)$/.test(low)) {
    return `n${low.slice(-1)}`;
  }
  if (/^alpha(\d)$/.test(low)) {
    return low.slice(5);
  }
  if (low === '右键' || low === '우클릭' || low === 'rmb' || low === 'mouse1') {
    return 'rightmousebutton';
  }
  if (low === '左键' || low === '좌클릭' || low === 'lmb' || low === 'mouse0') {
    return 'leftmousebutton';
  }
  if (low === '中键' || low === '휠클릭' || low === 'mmb' || low === 'mouse2') {
    return 'middlemousebutton';
  }
  if (low === 'escape') return 'esc';
  if (low === 'return') return 'enter';
  if (low === 'del') return 'delete';
  if (low === 'ins') return 'insert';
  if (low === 'pgup') return 'pageup';
  if (low === 'pgdn' || low === 'pgdown') return 'pagedown';
  return low;
}

/**
 * Normalizes keyboard shortcut strings from key description files and VTube Studio
 * `.vtube.json` (e.g. `LeftControl+F1`, `Ctrl + Shift - Numpad1`, `Ctrl & F10`, `Cmd+A`)
 * into a canonical comparison key.
 */
export function normalizeHotkeySpec(raw: string): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/^[[\](（）【】]+|[[\](（）【】]+$/g, '')
    .replace(/[＋&]/g, '+')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return '';

  const parts = cleaned.split(/[+-]/).filter(Boolean);
  const modifiers: string[] = [];
  const keys: string[] = [];

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'none') continue;
    const mod = normalizeModifierToken(low);
    if (mod) {
      if (!modifiers.includes(mod)) modifiers.push(mod);
    } else {
      const normKey = normalizeKeyToken(part);
      if (normKey) keys.push(normKey);
    }
  }

  if (keys.length === 0 && modifiers.length === 0) return '';
  modifiers.sort();
  return [...modifiers, ...keys].join('+');
}

export function formatHotkeyDisplay(normalized: string): string {
  if (!normalized) return '';
  return normalized
    .split('+')
    .map((tok) => {
      if (tok === 'ctrl') return 'Ctrl';
      if (tok === 'alt') return 'Alt';
      if (tok === 'shift') return 'Shift';
      if (tok === 'meta') return 'Meta';
      if (tok === 'rightmousebutton') return 'RightMouseButton';
      if (tok === 'leftmousebutton') return 'LeftMouseButton';
      if (tok === 'middlemousebutton') return 'MiddleMouseButton';
      return tok.toUpperCase();
    })
    .join('+');
}

function splitModifiersAndBaseKey(normalizedHotkey: string): {
  modifiers: string[];
  baseKey: string;
} {
  const parts = normalizedHotkey.split('+').filter(Boolean);
  const modifiers: string[] = [];
  const nonMod: string[] = [];
  for (const p of parts) {
    if (p === 'ctrl' || p === 'alt' || p === 'shift' || p === 'meta') {
      modifiers.push(p);
    } else {
      nonMod.push(p);
    }
  }
  modifiers.sort();
  return {
    modifiers,
    baseKey: (nonMod[nonMod.length - 1] ?? parts[parts.length - 1] ?? '').toLowerCase(),
  };
}

function extractBaseKeyToken(normalizedHotkey: string): string {
  return splitModifiersAndBaseKey(normalizedHotkey).baseKey.toUpperCase();
}

/**
 * Expands equivalent base key tokens for universal cross-matching:
 * - `0`..`9` <-> `n0`..`n9` <-> `alpha0`..`alpha9`
 * - `rightmousebutton` <-> `rt` <-> `右键`
 * - `leftmousebutton` <-> `lt` <-> `左键`
 * - `middlemousebutton` <-> `mt` <-> `中键`
 */
export function expandEquivalentBaseKeys(baseKeyRaw: string): string[] {
  const low = baseKeyRaw.trim().toLowerCase();
  if (!low) return [];

  const digitMatch = low.match(/^(?:n|alpha|numpad|keypad|num|小键盘|숫자패드)?(\d)$/);
  if (digitMatch) {
    const d = digitMatch[1];
    return Array.from(new Set([low, d, `n${d}`, `alpha${d}`]));
  }
  if (low === 'rightmousebutton' || low === 'rt' || low === '右键' || low === '우클릭') {
    return Array.from(new Set([low, 'rightmousebutton', 'rt', '右键']));
  }
  if (low === 'leftmousebutton' || low === 'lt' || low === '左键' || low === '좌클릭') {
    return Array.from(new Set([low, 'leftmousebutton', 'lt', '左键']));
  }
  if (low === 'middlemousebutton' || low === 'mt' || low === '中键' || low === '휠클릭') {
    return Array.from(new Set([low, 'middlemousebutton', 'mt', '中键']));
  }
  return [low];
}

/**
 * Expands a normalized hotkey into all Stage-2 equivalent combinations while preserving modifiers.
 */
export function expandEquivalentHotkeys(normalizedHotkey: string): string[] {
  if (!normalizedHotkey) return [];
  const { modifiers, baseKey } = splitModifiersAndBaseKey(normalizedHotkey);
  if (!baseKey) return [normalizedHotkey];
  const prefix = modifiers.length > 0 ? `${modifiers.join('+')}+` : '';
  const equivBases = expandEquivalentBaseKeys(baseKey);
  return Array.from(new Set([normalizedHotkey, ...equivBases.map((b) => `${prefix}${b}`)]));
}

const DOMAIN_BONUS_PATTERNS: Record<string, RegExp> = {
  'euc-kr':
    /(?:표정|기쁨|슬픔|화남|놀람|수줍|볼\s*붉|눈물|머리|고양이|토끼|꼬리|날개|의상|겉옷|소품|켜기|끄기|전환|숨기기|표시|단축키|안경|모자|기본|손짓|윙크|리본|이펙트|헤일로)/g,
  gb18030:
    /(?:开关|关闭|打开|切换|隐藏|显示|脸红|害羞|开心|微笑|生气|哭泣|流泪|星星眼|爱心眼|长发|短发|外套|衣服|帽|猫耳|兔耳|尾巴|翅膀|光环|水印|按键|快捷键|说明|正常|默认|表情|动作|道具|手势|小键盘|眼镜)/g,
  big5:
    /(?:開關|關閉|打開|切換|隱藏|顯示|臉紅|害羞|開心|微笑|生氣|哭泣|流淚|長髮|短髮|髮飾|眼鏡|貓耳|翅膀|光環|遊戲機|電話|按鍵|快捷鍵|說明|表情|動作|手勢)/g,
  'shift-jis':
    /(?:オン|オフ|切替|表示|非表示|赤面|照れ|笑顔|怒り|悲しみ|驚き|長髪|短髪|上着|衣装|眼鏡|メガネ|リボン|ウインク|ハイライト|涙目|尻尾|猫耳|通常|キー|表情)/g,
};

function scoreDecodedKeyTxt(decoded: string, encoding: string): number {
  let score = 0;
  let nonAsciiCount = 0;
  let cjkOrKanaOrHangul = 0;

  for (let i = 0; i < decoded.length; i++) {
    const c = decoded.charCodeAt(i);
    if (c === 0xfffd) {
      score -= 120;
    } else if (c === 0x09 || c === 0x0a || c === 0x0d || (c >= 0x20 && c <= 0x7e)) {
      score += 1;
    } else if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) {
      score -= 50;
    } else {
      nonAsciiCount += 1;
      if (c >= 0x3040 && c <= 0x30ff) {
        // Hiragana & Katakana
        score += 5;
        cjkOrKanaOrHangul += 1;
      } else if (c >= 0x4e00 && c <= 0x9fff) {
        score += 3;
        cjkOrKanaOrHangul += 1;
      } else if (c >= 0xac00 && c <= 0xd7a3) {
        score += 3;
        cjkOrKanaOrHangul += 1;
      } else if ((c >= 0x3000 && c <= 0x303f) || (c >= 0xff01 && c <= 0xff5e)) {
        // Fullwidth punctuation (e.g. ！ ？ ： 【 】)
        score += 2;
      } else if ((c >= 0x2600 && c <= 0x27bf) || (c >= 0xd800 && c <= 0xdfff)) {
        // Expressive symbols & emoji surrogate pairs
        score += 2;
      } else if (c >= 0xff61 && c <= 0xff9f) {
        // Halfwidth katakana (classic GBK/EUC-KR decoded as Shift-JIS mojibake)
        score -= 14;
      } else if (c >= 0x2500 && c <= 0x259f) {
        // Box drawing mojibake artifact
        score -= 8;
      } else {
        score -= 3;
      }
    }
  }

  // Script-specific domain vocabulary bonus resolves GB18030 vs EUC-KR vs Big5 vs Shift-JIS overlaps
  const domainRe = DOMAIN_BONUS_PATTERNS[encoding];
  if (domainRe) {
    const matches = decoded.match(domainRe);
    if (matches) {
      score += matches.length * 18;
    }
  } else if (encoding === 'utf-8') {
    for (const re of Object.values(DOMAIN_BONUS_PATTERNS)) {
      const matches = decoded.match(re);
      if (matches) score += matches.length * 18;
    }
    if (nonAsciiCount === 0 || cjkOrKanaOrHangul > 0) {
      score += 12;
    }
  }

  if (/(?:ctrl|alt|shift|f1[0-2]|f[1-9]|numpad)/i.test(decoded)) {
    score += 4;
  }

  return score;
}

function detectBomlessUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes.byteLength < 4) return null;
  const sampleLen = Math.min(bytes.byteLength, 512) & ~1;
  const pairCount = sampleLen / 2;
  if (pairCount < 2) return null;

  let evenNulls = 0;
  let oddNulls = 0;
  for (let i = 0; i < sampleLen; i += 2) {
    if (bytes[i] === 0) evenNulls += 1;
    if (bytes[i + 1] === 0) oddNulls += 1;
  }

  if (oddNulls >= 2 && oddNulls / pairCount >= 0.2 && oddNulls > evenNulls * 2) {
    return 'utf-16le';
  }
  if (evenNulls >= 2 && evenNulls / pairCount >= 0.2 && evenNulls > oddNulls * 2) {
    return 'utf-16be';
  }
  return null;
}

/**
 * Universal encoding auto-decoder for shortcut description files:
 * 1) UTF-16LE BOM, UTF-16BE BOM, and BOM-less UTF-16 null-byte pattern first
 * 2) Score-based selection across UTF-8, GB18030, EUC-KR, Shift-JIS, and Big5
 */
export function decodeKeyTxtBytes(bytes: Uint8Array): string {
  if (!bytes || bytes.byteLength === 0) return '';

  // 1) Explicit UTF-16 BOMs
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const evenSlice = bytes.byteLength % 2 === 0 ? bytes : bytes.subarray(0, bytes.byteLength - 1);
    return stripBom(new TextDecoder('utf-16le').decode(evenSlice));
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const evenSlice = bytes.byteLength % 2 === 0 ? bytes : bytes.subarray(0, bytes.byteLength - 1);
    return stripBom(new TextDecoder('utf-16be').decode(evenSlice));
  }

  // 2) BOM-less UTF-16 null-byte pattern detection
  const bomlessUtf16 = detectBomlessUtf16(bytes);
  if (bomlessUtf16) {
    try {
      const evenSlice = bytes.byteLength % 2 === 0 ? bytes : bytes.subarray(0, bytes.byteLength - 1);
      const decoded = stripBom(new TextDecoder(bomlessUtf16, { fatal: true }).decode(evenSlice));
      if (decoded.trim().length > 0) {
        return decoded;
      }
    } catch {
      // Continue to byte-oriented encodings
    }
  }

  // 3) Explicit UTF-8 BOM or pure ASCII fast path
  const hasUtf8Bom =
    bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let isPureAscii = true;
  for (let i = 0; i < bytes.byteLength; i++) {
    if (bytes[i] >= 0x80) {
      isPureAscii = false;
      break;
    }
  }
  if (hasUtf8Bom || isPureAscii) {
    try {
      return stripBom(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      // Fall through to scored candidates
    }
  }

  // 4) Compare text validity scores across UTF-8, GB18030, EUC-KR, Shift-JIS, Big5
  const encodings = ['utf-8', 'gb18030', 'euc-kr', 'shift-jis', 'big5'] as const;
  let bestText = '';
  let bestScore = -Infinity;

  for (const enc of encodings) {
    try {
      const decoded = stripBom(new TextDecoder(enc, { fatal: true }).decode(bytes));
      const score = scoreDecodedKeyTxt(decoded, enc);
      if (score > bestScore) {
        bestScore = score;
        bestText = decoded;
      }
    } catch {
      // Encoding rejected bytes
    }
  }

  return bestText || stripBom(new TextDecoder('utf-8').decode(bytes));
}

const MODIFIER_WORD_PATTERN =
  '(?:leftcontrol|rightcontrol|control|lctrl|rctrl|ctrl|leftalt|rightalt|lalt|ralt|alt|leftshift|rightshift|lshift|rshift|shift|leftcommand|rightcommand|command|cmd|leftmeta|rightmeta|meta|win|super)';

// Longest token first so `Ctrl+F10` never truncates to `Ctrl+F1` and `Ctrl+F！` still matches `Ctrl+F`
const KEY_TOKEN_ORDERED_PATTERN =
  '(?:f1[0-2]|f[1-9]|numpad\\d|keypad\\d|num\\d|n\\d|小键盘\\d|숫자패드\\d|alpha\\d|rightmousebutton|leftmousebutton|middlemousebutton|space|tab|enter|esc|backspace|insert|delete|home|end|pageup|pagedown|up|down|left|right|lt|rt|右键|左键|中键|[a-z0-9])';

const MOD_COMBO_PATTERN = `(?:${MODIFIER_WORD_PATTERN}\\s*[+＋&\\-]\\s*)+${KEY_TOKEN_ORDERED_PATTERN}(?![a-z0-9])`;

// Global anchor regex for single-line concatenated formats like `Ctrl+1...Ctrl+2...Ctrl+F10...Ctrl+F！`
const GLOBAL_MOD_ANCHOR_RE = new RegExp(
  `(?<![a-z0-9])(?:\\[\\s*(${MOD_COMBO_PATTERN})\\s*\\]|【\\s*(${MOD_COMBO_PATTERN})\\s*】|\\(\\s*(${MOD_COMBO_PATTERN})\\s*\\)|（\\s*(${MOD_COMBO_PATTERN})\\s*）|(${MOD_COMBO_PATTERN}))`,
  'gi'
);

const STANDALONE_HOTKEY_RE = new RegExp(
  `^(?:\\[\\s*|【\\s*|\\(\\s*|（\\s*)?(${MOD_COMBO_PATTERN}|${KEY_TOKEN_ORDERED_PATTERN})(?:\\s*\\]|\\s*】|\\s*\\)|\\s*）)?$`,
  'i'
);

const BRACKETED_HOTKEY_LINE_RE = new RegExp(
  `^(?:\\[\\s*(${MOD_COMBO_PATTERN}|${KEY_TOKEN_ORDERED_PATTERN})\\s*\\]|【\\s*(${MOD_COMBO_PATTERN}|${KEY_TOKEN_ORDERED_PATTERN})\\s*】|\\(\\s*(${MOD_COMBO_PATTERN}|${KEY_TOKEN_ORDERED_PATTERN})\\s*\\)|（\\s*(${MOD_COMBO_PATTERN}|${KEY_TOKEN_ORDERED_PATTERN})\\s*）)(?:\\s*[:=：\\-—·→>]+\\s*|\\s*)(.+)$`,
  'i'
);

const MODIFIER_COMBO_LINE_RE = new RegExp(
  `^(${MOD_COMBO_PATTERN})(?:\\s*[:=：\\-—·→>]+\\s*|\\s+|$)(.+)$`,
  'i'
);

const MODIFIER_COMBO_TIGHT_LINE_RE = new RegExp(
  `^(${MOD_COMBO_PATTERN})([^a-z0-9+＋&\\-\\s].*)$`,
  'i'
);

const SINGLE_KEY_DELIMITED_LINE_RE = new RegExp(
  `^(${KEY_TOKEN_ORDERED_PATTERN})(?:\\s*[:=：\\-—·→>]+\\s*|\\s+)(.+)$`,
  'i'
);

// Tight non-spaced single key followed directly by non-ASCII/CJK or expressive symbol (e.g. `F1脸红`, `E外套`, `Q！`)
const SINGLE_KEY_TIGHT_LINE_RE = new RegExp(
  `^(${KEY_TOKEN_ORDERED_PATTERN})([^\\x00-\\x7f!?:;=\\-\\s]|[!！?？♥❤♡★☆⭐✨💢💧💦🎵🎶].*)$`,
  'iu'
);

const SINGLE_KEY_TIGHT_CJK_RE = new RegExp(
  `^(${KEY_TOKEN_ORDERED_PATTERN})((?:[^\\x00-\\x7f]|[!！?？♥❤♡★☆]).*)$`,
  'i'
);

const REVERSED_MOD_OR_SPECIAL_KEY_PATTERN =
  `(?:${MOD_COMBO_PATTERN}|f1[0-2]|f[1-9]|numpad\\d|keypad\\d|num\\d|n\\d|小键盘\\d|숫자패드\\d|alpha\\d|rightmousebutton|leftmousebutton|middlemousebutton|space|tab|enter|esc|backspace|insert|delete|home|end|pageup|pagedown|lt|rt|右键|左键|中键)`;

const REVERSED_LINE_RE = new RegExp(
  `^(.+?)\\s*(?:[:=：\\-—·→>]+\\s*|\\s+)(?:\\[\\s*(${REVERSED_MOD_OR_SPECIAL_KEY_PATTERN}|[a-z0-9])\\s*\\]|【\\s*(${REVERSED_MOD_OR_SPECIAL_KEY_PATTERN}|[a-z0-9])\\s*】|\\(\\s*(${REVERSED_MOD_OR_SPECIAL_KEY_PATTERN}|[a-z0-9])\\s*\\)|（\\s*(${REVERSED_MOD_OR_SPECIAL_KEY_PATTERN}|[a-z0-9])\\s*）|(${REVERSED_MOD_OR_SPECIAL_KEY_PATTERN}))$`,
  'i'
);

const REVERSED_DELIMITED_SINGLE_KEY_RE = new RegExp(
  `^(.+?)\\s*[:=：\\-—·→>]+\\s*(${KEY_TOKEN_ORDERED_PATTERN})$`,
  'i'
);

const LIST_PREFIX_RE = /^(?:(?:\d{1,3}|[①-⑳])\s*[.)、）]\s*|[•·*▪▸►]\s*|-\s+)/;

const PURE_DIVIDER_RE = /^[=\-*_~─━═—·•\s|｜]+$/;
const STANDALONE_SECTION_HEADER_RE = /^(?:[[【][^\]】]+[\]】]|#{1,6}\s+.+)$/;

function cleanParsedDescription(raw: string): string {
  return raw
    .replace(/^[:=：\-—·→>\s]+/, '')
    .replace(/[\s,;；|｜]+$/, '')
    .trim();
}

function isValidParsedDescription(desc: string): boolean {
  if (!desc) return false;
  // Reject pure separator / numeric-only noise, while preserving `!`, `！`, `?`, `♥`, `★`, emojis
  if (/^[\d\s+\-=:：·—_|｜,;；.]+$/.test(desc)) return false;
  return true;
}

function parseSingleSegmentPair(segment: string): { rawHotkey: string; rawDesc: string } | null {
  const cleaned = segment
    .replace(/＋/g, '+')
    .replace(/　/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  if (PURE_DIVIDER_RE.test(cleaned)) return null;
  if (cleaned.startsWith('//')) return null;

  // Strip optional bullet/number prefix when the remainder still represents a hotkey entry
  const tryCandidates = [cleaned];
  const strippedList = cleaned.replace(LIST_PREFIX_RE, '').trim();
  if (strippedList && strippedList !== cleaned && strippedList.length >= 2) {
    tryCandidates.unshift(strippedList);
  }

  for (const cand of tryCandidates) {
    // Skip standalone section header `[Expressions]` or `# Section` with no hotkey mapping
    if (STANDALONE_SECTION_HEADER_RE.test(cand) && !BRACKETED_HOTKEY_LINE_RE.test(cand)) {
      continue;
    }

    // 1) Bracketed hotkey prefix: `[Ctrl+F1] 脸红`, `【F1】 害羞`
    const bracketMatch = cand.match(BRACKETED_HOTKEY_LINE_RE);
    if (bracketMatch) {
      const hk = (bracketMatch[1] || bracketMatch[2] || bracketMatch[3] || bracketMatch[4] || '').trim();
      const desc = cleanParsedDescription(bracketMatch[5] || '');
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    // 2) Modifier combo with delimiter/space: `Ctrl+F1 脸红`, `Ctrl+Shift+1: 外套`
    const modMatch = cand.match(MODIFIER_COMBO_LINE_RE);
    if (modMatch) {
      const hk = modMatch[1].trim();
      const desc = cleanParsedDescription(modMatch[2] || '');
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    // 3) Tight modifier combo glued directly to CJK/symbol: `Ctrl+F1脸红`, `Ctrl+F！`
    const modTightMatch = cand.match(MODIFIER_COMBO_TIGHT_LINE_RE);
    if (modTightMatch) {
      const hk = modTightMatch[1].trim();
      const desc = cleanParsedDescription(modTightMatch[2] || '');
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    // 4) Single key with space/delimiter: `F10 - 眼镜`, `E: 外套`, `N1 害羞`
    const singleDelimMatch = cand.match(SINGLE_KEY_DELIMITED_LINE_RE);
    if (singleDelimMatch) {
      const hk = singleDelimMatch[1].trim();
      const desc = cleanParsedDescription(singleDelimMatch[2] || '');
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    // 5) Tight non-spaced single key glued to CJK/symbol: `F1脸红`, `E外套`, `Q！`
    const singleTightMatch = cand.match(SINGLE_KEY_TIGHT_CJK_RE) || cand.match(SINGLE_KEY_TIGHT_LINE_RE);
    if (singleTightMatch) {
      const hk = singleTightMatch[1].trim();
      const desc = cleanParsedDescription(singleTightMatch[2] || '');
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    // 6) Reversed format: `설명: Ctrl+F1`, `볼 붉히기 [F1]`, `겉옷: E`
    const revMatch = cand.match(REVERSED_LINE_RE);
    if (revMatch) {
      const desc = cleanParsedDescription(revMatch[1] || '');
      const hk = (revMatch[2] || revMatch[3] || revMatch[4] || revMatch[5] || revMatch[6] || '').trim();
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }

    const revSingleMatch = cand.match(REVERSED_DELIMITED_SINGLE_KEY_RE);
    if (revSingleMatch) {
      const desc = cleanParsedDescription(revSingleMatch[1] || '');
      const hk = revSingleMatch[2].trim();
      if (hk && isValidParsedDescription(desc)) {
        return { rawHotkey: hk, rawDesc: desc };
      }
    }
  }

  return null;
}

function extractGlobalModifierAnchorPairs(line: string): Array<{ rawHotkey: string; rawDesc: string }> {
  const matches: Array<{ start: number; end: number; hotkey: string }> = [];
  GLOBAL_MOD_ANCHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = GLOBAL_MOD_ANCHOR_RE.exec(line)) !== null) {
    const hotkey = (m[1] || m[2] || m[3] || m[4] || m[5] || '').trim();
    if (!hotkey) continue;
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      hotkey,
    });
  }
  if (matches.length < 2) return [];

  const out: Array<{ rawHotkey: string; rawDesc: string }> = [];
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : line.length;
    const rawSlice = line.slice(cur.end, nextStart);
    const cleanedDesc = cleanParsedDescription(rawSlice);
    if (isValidParsedDescription(cleanedDesc)) {
      out.push({ rawHotkey: cur.hotkey, rawDesc: cleanedDesc });
    }
  }
  return out;
}

function splitMultiColumnLine(line: string, isCsv: boolean): string[] {
  const hasExplicitColDelim = /[\t|｜;；]|\s{2,}/.test(line);
  if (!hasExplicitColDelim) {
    if (isCsv && line.includes(',')) {
      const csvParts = line
        .split(',')
        .map((c) => c.trim().replace(/^["']|["']$/g, '').trim())
        .filter(Boolean);
      if (csvParts.length >= 2 && STANDALONE_HOTKEY_RE.test(csvParts[0])) {
        return [`${csvParts[0]} ${csvParts[1]}`];
      }
      if (csvParts.length >= 2 && STANDALONE_HOTKEY_RE.test(csvParts[1])) {
        return [`${csvParts[1]} ${csvParts[0]}`];
      }
    }
    return [line];
  }

  const cells = line
    .split(/(?:\t+|[|｜;；]+|\s{2,})/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (cells.length <= 1) return [line];

  const segments: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const nextCell = cells[i + 1];
    // Pair tabular `KEY \t DESCRIPTION` or `KEY    DESCRIPTION` columns
    if (
      nextCell &&
      STANDALONE_HOTKEY_RE.test(cell) &&
      !STANDALONE_HOTKEY_RE.test(nextCell) &&
      !parseSingleSegmentPair(nextCell)
    ) {
      segments.push(`${cell} ${nextCell}`);
      i += 1;
      continue;
    }
    // Pair reversed tabular `DESCRIPTION \t KEY` columns
    if (
      nextCell &&
      !STANDALONE_HOTKEY_RE.test(cell) &&
      !parseSingleSegmentPair(cell) &&
      STANDALONE_HOTKEY_RE.test(nextCell)
    ) {
      segments.push(`${nextCell} ${cell}`);
      i += 1;
      continue;
    }
    segments.push(cell);
  }
  return segments;
}

/**
 * Universal parser for shortcut explanation files across diverse Live2D / VTS formats:
 * - Single-line concatenated (`Ctrl+1脸红Ctrl+2开心...Ctrl+F10眼镜Ctrl+F！`)
 * - Multi-column tabular rows (tabs, multiple spaces, semicolons, pipes, CSV)
 * - Bracketed hotkeys (`[Ctrl+F1]`, `【F1】`), numbered/bulleted lists (`1.`, `1)`)
 * - Tight non-spaced notation (`F1脸红`, `E外套`), reversed notation (`설명: Ctrl+F1`)
 * - Pure symbol / emoji descriptions (`！`, `?`, `♥`, `★`, emojis)
 */
export function parseGimmickKeyTxt(rawText: string, sourceFile?: string): GimmickKeyTxtEntry[] {
  if (!rawText) return [];
  const isCsv = Boolean(sourceFile && sourceFile.toLowerCase().endsWith('.csv'));
  const lines = stripBom(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const entries: GimmickKeyTxtEntry[] = [];
  const seen = new Set<string>();

  const pushPair = (rawHotkey: string, rawDesc: string) => {
    const cleanedDesc = cleanParsedDescription(rawDesc);
    if (!isValidParsedDescription(cleanedDesc)) return;
    const normalizedHotkey = normalizeHotkeySpec(rawHotkey);
    if (!normalizedHotkey) return;

    const dedupKey = `${normalizedHotkey}|${cleanedDesc.toLowerCase()}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);

    const hotkey = formatHotkeyDisplay(normalizedHotkey);
    const rawKeyToken = extractBaseKeyToken(normalizedHotkey);
    const koreanLabel = translateGimmickLabelOffline(cleanedDesc) || cleanedDesc;

    entries.push({
      hotkey,
      normalizedHotkey,
      rawKeyToken,
      rawDescription: cleanedDesc,
      koreanLabel,
      ...(sourceFile ? { sourceFile } : {}),
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/＋/g, '+').replace(/　/g, ' ').trim();
    if (!line || line.length < 2) continue;
    if (PURE_DIVIDER_RE.test(line) || line.startsWith('//')) continue;

    // First try global modifier-combo anchor tokenizer for concatenated / multi-entry lines
    const globalPairs = extractGlobalModifierAnchorPairs(line);
    if (globalPairs.length >= 2) {
      for (const pair of globalPairs) {
        pushPair(pair.rawHotkey, pair.rawDesc);
      }
      continue;
    }

    // Otherwise split multi-column rows (tabs, pipes, semicolons, multi-spaces, CSV) and parse each segment
    const segments = splitMultiColumnLine(line, isCsv);
    for (const seg of segments) {
      const segGlobal = extractGlobalModifierAnchorPairs(seg);
      if (segGlobal.length >= 2) {
        for (const pair of segGlobal) {
          pushPair(pair.rawHotkey, pair.rawDesc);
        }
        continue;
      }
      const parsed = parseSingleSegmentPair(seg);
      if (parsed) {
        pushPair(parsed.rawHotkey, parsed.rawDesc);
      }
    }
  }

  return entries;
}

const KEY_DOC_EXT_RE = /\.(txt|md|csv|ini)$/i;

/**
 * Auto-discovers shortcut description files (`.txt`, `.md`, `.csv`, `.ini`) bundled inside
 * a Live2D ZIP archive while excluding license and changelog files.
 * Non-`.txt` files require at least 2 parsed shortcut entries to avoid false positives.
 */
export function extractKeyTxtEntriesFromZipFiles(
  files: Map<string, Uint8Array>,
  baseDir: string,
  allowArchiveWide = true
): { detectedFiles: string[]; entries: GimmickKeyTxtEntry[] } {
  const folderPrefix = baseDir ? `${baseDir.toLowerCase()}/` : '';
  const docPaths = Array.from(files.keys()).filter((p) => {
    const lower = p.toLowerCase();
    if (!KEY_DOC_EXT_RE.test(lower)) return false;
    if (lower.includes('license') || lower.includes('copying') || lower.includes('changelog')) {
      return false;
    }
    if (!allowArchiveWide && folderPrefix && !lower.startsWith(folderPrefix)) {
      return false;
    }
    const data = files.get(p);
    return Boolean(data && data.byteLength > 0 && data.byteLength <= 256 * 1024);
  });

  // Prioritize files whose name suggests hotkey/key documentation
  const scoreDocPath = (p: string): number => {
    const base = (p.split('/').pop() || p).toLowerCase();
    let score = 0;
    if (folderPrefix && p.toLowerCase().startsWith(folderPrefix)) score += 20;
    if (base.endsWith('.txt')) score += 5;
    if (/(key|hotkey|shortcut|按键|快捷键|说明|단축키|표정|기믹|control|manual)/i.test(base)) {
      score += 50;
    }
    if (/readme/i.test(base)) score += 10;
    return score;
  };
  docPaths.sort((a, b) => scoreDocPath(b) - scoreDocPath(a) || a.localeCompare(b));

  const detectedFiles: string[] = [];
  const entries: GimmickKeyTxtEntry[] = [];
  const seenKey = new Set<string>();

  for (const docPath of docPaths) {
    const bytes = files.get(docPath);
    if (!bytes) continue;
    const text = decodeKeyTxtBytes(bytes);
    const parsed = parseGimmickKeyTxt(text, docPath);
    const minRequired = docPath.toLowerCase().endsWith('.txt') ? 1 : 2;
    if (parsed.length < minRequired) continue;
    detectedFiles.push(docPath);
    for (const entry of parsed) {
      const k = `${entry.normalizedHotkey}|${entry.rawDescription.toLowerCase()}`;
      if (seenKey.has(k)) continue;
      seenKey.add(k);
      entries.push(entry);
    }
  }

  return { detectedFiles, entries };
}

function normalizeMatchToken(raw: string): string {
  return raw
    .replace(/\.(exp3|motion3)\.json$/i, '')
    .normalize('NFC')
    .replace(/[\s_\-·:]+/g, '')
    .toLowerCase();
}

interface KeyTxtLookupIndex {
  byExactHotkey: Map<string, GimmickKeyTxtEntry>;
  byEquivHotkey: Map<string, GimmickKeyTxtEntry>;
  byBaseKeyList: Map<string, GimmickKeyTxtEntry[]>;
  byNormDesc: Map<string, GimmickKeyTxtEntry>;
}

function buildKeyTxtLookupIndex(entries: GimmickKeyTxtEntry[]): KeyTxtLookupIndex {
  const byExactHotkey = new Map<string, GimmickKeyTxtEntry>();
  const byEquivHotkey = new Map<string, GimmickKeyTxtEntry>();
  const byBaseKeyList = new Map<string, GimmickKeyTxtEntry[]>();
  const byNormDesc = new Map<string, GimmickKeyTxtEntry>();

  for (const entry of entries) {
    const normHk = normalizeHotkeySpec(entry.normalizedHotkey || entry.hotkey);
    if (normHk) {
      if (!byExactHotkey.has(normHk)) {
        byExactHotkey.set(normHk, entry);
      }
      for (const eq of expandEquivalentHotkeys(normHk)) {
        if (!byEquivHotkey.has(eq)) {
          byEquivHotkey.set(eq, entry);
        }
      }
      const { baseKey } = splitModifiersAndBaseKey(normHk);
      for (const bKey of expandEquivalentBaseKeys(baseKey || entry.rawKeyToken)) {
        const list = byBaseKeyList.get(bKey) ?? [];
        if (!list.includes(entry)) {
          list.push(entry);
          byBaseKeyList.set(bKey, list);
        }
      }
    } else if (entry.rawKeyToken) {
      for (const bKey of expandEquivalentBaseKeys(entry.rawKeyToken)) {
        const list = byBaseKeyList.get(bKey) ?? [];
        if (!list.includes(entry)) {
          list.push(entry);
          byBaseKeyList.set(bKey, list);
        }
      }
    }

    const descKey = normalizeMatchToken(entry.rawDescription);
    if (descKey && !byNormDesc.has(descKey)) {
      byNormDesc.set(descKey, entry);
    }
    const koKey = normalizeMatchToken(entry.koreanLabel);
    if (koKey && !byNormDesc.has(koKey)) {
      byNormDesc.set(koKey, entry);
    }
  }

  return { byExactHotkey, byEquivHotkey, byBaseKeyList, byNormDesc };
}

function pickBestBaseKeyCandidate(
  candidates: GimmickKeyTxtEntry[] | undefined,
  actionModifiers: string[]
): GimmickKeyTxtEntry | undefined {
  if (!candidates || candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];

  const actionModSet = new Set(actionModifiers);
  let best = candidates[0];
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const candMods = splitModifiersAndBaseKey(cand.normalizedHotkey).modifiers;
    let score = 0;
    if (
      candMods.length === actionModifiers.length &&
      candMods.every((m) => actionModSet.has(m))
    ) {
      score += 100;
    } else if (actionModifiers.length > 0) {
      const overlap = candMods.filter((m) => actionModSet.has(m)).length;
      if (overlap > 0) {
        score += 40 + overlap * 10 - Math.abs(candMods.length - actionModifiers.length) * 5;
      } else if (candMods.length === 0) {
        // Modifier-omitted entry in description file matches modifier-qualified action
        score += 25;
      } else {
        score -= 10;
      }
    } else {
      // Action has no modifier hint (e.g. standalone `F1.exp3.json`): prefer modifier-less or Ctrl entry
      if (candMods.length === 0) score += 30;
      else if (candMods.length === 1 && candMods[0] === 'ctrl') score += 20;
      else score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

function findMatchingKeyTxtEntryForAction(
  action: Live2dQuickAction,
  index: KeyTxtLookupIndex,
  cdi3ParamName?: string
): GimmickKeyTxtEntry | undefined {
  const rawLabel = action.originalLabel ?? action.label;
  const normHint = action.hotkeyHint ? normalizeHotkeySpec(action.hotkeyHint) : '';
  const hintSplit = normHint ? splitModifiersAndBaseKey(normHint) : { modifiers: [], baseKey: '' };
  const normExpr = action.expressionName ? normalizeMatchToken(action.expressionName) : '';
  const normLabel = normalizeMatchToken(rawLabel);
  const normParam = action.parameterId ? normalizeMatchToken(action.parameterId) : '';
  const normCdi3 = cdi3ParamName ? normalizeMatchToken(cdi3ParamName) : '';

  // Stage 1: Exact normalized full hotkey match
  if (normHint) {
    const exact = index.byExactHotkey.get(normHint);
    if (exact) return exact;
  }

  // Stage 2: Number / Numpad / Alpha & mouse button equivalence cross-matching
  if (normHint) {
    for (const eq of expandEquivalentHotkeys(normHint)) {
      const hit = index.byEquivHotkey.get(eq);
      if (hit) return hit;
    }
  }
  for (const keyCandidate of [normExpr, normLabel]) {
    if (!keyCandidate || !PURE_KEY_CODE_RE.test(keyCandidate)) continue;
    const normSolo = normalizeHotkeySpec(keyCandidate);
    if (normSolo) {
      const exactSolo = index.byExactHotkey.get(normSolo);
      if (exactSolo) return exactSolo;
      for (const eq of expandEquivalentHotkeys(normSolo)) {
        const hit = index.byEquivHotkey.get(eq);
        if (hit) return hit;
      }
    }
  }

  // Stage 3: Modifier-stripped base key token match (prioritizing modifier overlap)
  if (hintSplit.baseKey) {
    const hit = pickBestBaseKeyCandidate(
      index.byBaseKeyList.get(hintSplit.baseKey),
      hintSplit.modifiers
    );
    if (hit) return hit;
  }
  for (const tokenCandidate of [normExpr, normLabel]) {
    if (!tokenCandidate || !PURE_KEY_CODE_RE.test(tokenCandidate)) continue;
    const normTok = normalizeKeyToken(tokenCandidate);
    if (normTok) {
      const hit = pickBestBaseKeyCandidate(
        index.byBaseKeyList.get(normTok),
        hintSplit.modifiers
      );
      if (hit) return hit;
    }
  }

  // Stage 4: Normalized match on original label, .exp3.json filename, or CDI3 parameter name
  return (
    (normExpr ? index.byNormDesc.get(normExpr) : undefined) ??
    (normLabel ? index.byNormDesc.get(normLabel) : undefined) ??
    (normCdi3 ? index.byNormDesc.get(normCdi3) : undefined) ??
    (normParam ? index.byNormDesc.get(normParam) : undefined)
  );
}

function findMatchingKeyTxtEntryForExpression(
  exprName: string,
  index: KeyTxtLookupIndex
): GimmickKeyTxtEntry | undefined {
  const normExpr = normalizeMatchToken(exprName);
  if (!normExpr) return undefined;

  if (PURE_KEY_CODE_RE.test(normExpr)) {
    const normSolo = normalizeHotkeySpec(normExpr);
    if (normSolo) {
      const exact = index.byExactHotkey.get(normSolo);
      if (exact) return exact;
      for (const eq of expandEquivalentHotkeys(normSolo)) {
        const hit = index.byEquivHotkey.get(eq);
        if (hit) return hit;
      }
    }
    const baseTok = normalizeKeyToken(normExpr);
    const byBase = pickBestBaseKeyCandidate(index.byBaseKeyList.get(baseTok), []);
    if (byBase) return byBase;
  }

  return index.byNormDesc.get(normExpr);
}

export interface KeyTxtApplicationResult {
  quickActions: Live2dQuickAction[];
  displayLabels: Record<string, string>;
  matchedCount: number;
}

/**
 * Matches parsed shortcut description entries onto existing quick actions and expressions
 * via 4-stage universal matching, immediately reflecting translated label or rawDescription
 * without mutating internal IDs or filenames.
 */
export function applyKeyTxtEntriesToQuickActions(params: {
  quickActions: Live2dQuickAction[];
  expressions?: Live2dExpressionEntry[];
  entries: GimmickKeyTxtEntry[];
  existingLabels?: Record<string, string>;
  cdi3ParameterDisplayNames?: Record<string, string>;
}): KeyTxtApplicationResult {
  const displayLabels: Record<string, string> = { ...params.existingLabels };
  if (params.entries.length === 0) {
    return {
      quickActions: params.quickActions,
      displayLabels,
      matchedCount: 0,
    };
  }

  const index = buildKeyTxtLookupIndex(params.entries);
  let matchedCount = 0;

  const updatedActions = params.quickActions.map((action) => {
    const cdi3Name = action.parameterId
      ? params.cdi3ParameterDisplayNames?.[action.parameterId]
      : undefined;
    const matched = findMatchingKeyTxtEntryForAction(action, index, cdi3Name);
    if (!matched) return action;

    matchedCount += 1;
    const resolvedLabel = matched.koreanLabel?.trim() || matched.rawDescription.trim();
    if (resolvedLabel) {
      displayLabels[action.id] = resolvedLabel;
      if (action.expressionName) {
        displayLabels[`expr:${action.expressionName}`] = resolvedLabel;
      }
    }

    return {
      ...action,
      originalLabel: action.originalLabel ?? action.label,
      hotkeyHint: action.hotkeyHint || matched.hotkey,
    };
  });

  // Also map expressions that may not have a quickAction yet
  for (const expr of params.expressions ?? []) {
    const matched = findMatchingKeyTxtEntryForExpression(expr.name, index);
    if (matched) {
      const resolvedLabel = matched.koreanLabel?.trim() || matched.rawDescription.trim();
      if (resolvedLabel && !displayLabels[`expr:${expr.name}`]) {
        displayLabels[`expr:${expr.name}`] = resolvedLabel;
      }
    }
  }

  return {
    quickActions: updatedActions,
    displayLabels,
    matchedCount,
  };
}

const DIALOGUE_MOOD_PATTERNS: ReadonlyArray<{
  moodKey: BuiltInMoodKey;
  positive: RegExp[];
  negative?: RegExp[];
}> = [
  {
    moodKey: 'happy',
    positive: [
      /기쁨|미소|웃|행복|즐거|활짝|별\s*눈|하트\s*눈|신남|하트/,
      /开心|微笑|笑脸|大笑|高兴|快乐|兴奋|星星眼|爱心眼|笑|♥|❤/,
      /笑顔|嬉し|楽し|喜び|星目|ハート目/,
      /\b(happy|smile|joy|laugh|cheer|fun|grin|delight)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b|어두|쓴웃음|苦笑/i],
  },
  {
    moodKey: 'shy',
    positive: [
      /볼\s*붉|수줍|부끄|홍조|볼터치/,
      /脸红|臉紅|害羞|红晕|紅暈|腮红/,
      /赤面|照れ/,
      /\b(shy|blush|embarrass|bashful|fluster)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'sad',
    positive: [
      /슬픔|울기|울음|눈물|서운|우울|눈물\s*글썽/,
      /哭泣|大哭|流泪|流淚|哭哭|泪眼|淚眼|泪目|委屈|伤心|傷心|难过|難過|哭/,
      /悲し|涙|泣き/,
      /\b(sad|cry|crying|tear|tears|teary|depress|sorry|gloom)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'angry',
    positive: [
      /화남|분노|짜증|삐짐|볼\s*부풀|입\s*삐죽|화남\s*표시/,
      /生气|生氣|愤怒|憤怒|鼓嘴|嘟嘴|气鼓鼓|怒|💢/,
      /怒り/,
      /\b(angry|mad|furious|pout|annoy|rage)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'surprised',
    positive: [
      /놀람|깜짝|충격|경악|느낌표/,
      /惊讶|驚訝|惊吓|震惊|震驚|吃惊|惊恐|惊|驚|^[!！❗]+$/,
      /驚き|驚/,
      /\b(surpris|shock|astonish|wow|startle|gasp)\b/i,
    ],
    negative: [/끄기|关闭|關閉|オフ|\boff\b/i],
  },
  {
    moodKey: 'neutral',
    positive: [
      /^(기본|평온|보통|초기화|복귀)$/,
      /^(默认|默認|普通|通常|正常|原版|重置|恢复|还原)$/,
      /\b(neutral|normal|default|reset|calm|idle)\b/i,
    ],
    negative: [/손|팔|머리|겉옷|옷|귀|꼬리|날개|끄기|关闭|關閉|手|发|髮|衣|耳|尾|翅/i],
  },
];

/**
 * Infers dialogue emotion bindings (`neutral`, `happy`, `sad`, `angry`, `shy`, `surprised`)
 * from original expression names, translated Korean labels, normalized hotkey hints,
 * and cross-matched shortcut description entries regardless of `.exp3.json` naming style.
 */
export function inferLive2dMoodBindingsFromLabels(params: {
  expressions: Live2dExpressionEntry[];
  motionGroups?: Record<string, string[]>;
  quickActions?: Live2dQuickAction[];
  displayLabels?: Record<string, string>;
  keyTxtEntries?: GimmickKeyTxtEntry[];
  existingBindings?: Record<string, Live2dMoodBinding>;
  overwriteExisting?: boolean;
}): Record<string, Live2dMoodBinding> {
  const nextBindings: Record<string, Live2dMoodBinding> = {
    ...params.existingBindings,
  };

  const entries = params.keyTxtEntries ?? [];
  const keyIndex = entries.length > 0 ? buildKeyTxtLookupIndex(entries) : null;

  // Build rich searchable corpus for each expression including cross-matched hotkey descriptions
  const exprCorpus = params.expressions.map((expr) => {
    const tokens: string[] = [expr.name, expr.file];
    const directLabel = params.displayLabels?.[`expr:${expr.name}`];
    if (directLabel) tokens.push(directLabel);

    const normExpr = normalizeMatchToken(expr.name);
    const linkedActions: Live2dQuickAction[] = [];

    for (const action of params.quickActions ?? []) {
      const sameExpr =
        (action.expressionName &&
          action.expressionName.toLowerCase() === expr.name.toLowerCase()) ||
        (action.expressionName && normalizeMatchToken(action.expressionName) === normExpr);
      if (sameExpr) {
        linkedActions.push(action);
        tokens.push(action.label);
        if (action.originalLabel) tokens.push(action.originalLabel);
        const mapped = params.displayLabels?.[action.id];
        if (mapped) tokens.push(mapped);
      }
    }

    if (keyIndex) {
      // Match via linked action hotkeyHint (exact, Stage-2 cross-match, Stage-3 base token, Stage-4 desc)
      for (const action of linkedActions) {
        const matched = findMatchingKeyTxtEntryForAction(action, keyIndex);
        if (matched) {
          tokens.push(matched.rawDescription, matched.koreanLabel);
        }
      }
      // Match directly by expression name / key token
      const directEntry = findMatchingKeyTxtEntryForExpression(expr.name, keyIndex);
      if (directEntry) {
        tokens.push(directEntry.rawDescription, directEntry.koreanLabel);
      }
      // Also check cross-matched hotkey keys across all entries for linked action hints
      for (const action of linkedActions) {
        if (!action.hotkeyHint) continue;
        const normHint = normalizeHotkeySpec(action.hotkeyHint);
        for (const eq of expandEquivalentHotkeys(normHint)) {
          const hit = keyIndex.byEquivHotkey.get(eq);
          if (hit) {
            tokens.push(hit.rawDescription, hit.koreanLabel);
          }
        }
      }
    }

    // Also include offline translation of expression name
    const offline = translateGimmickLabelOffline(expr.name);
    if (offline) tokens.push(offline);

    const uniqueTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
    return {
      expr,
      searchParts: uniqueTokens,
    };
  });

  const groupNames = Object.keys(params.motionGroups ?? {});

  for (const rule of DIALOGUE_MOOD_PATTERNS) {
    const existing = nextBindings[rule.moodKey];
    const existingExprValid =
      existing?.expressionName &&
      params.expressions.some((e) => e.name === existing.expressionName);

    let bestExpr: Live2dExpressionEntry | undefined;
    let bestScore = 0;

    for (const candidate of exprCorpus) {
      const joined = candidate.searchParts.join(' ');
      if (rule.negative?.some((neg) => neg.test(joined))) continue;

      let score = 0;
      for (const part of candidate.searchParts) {
        if (rule.positive.some((pos) => pos.test(part))) {
          score += part.length <= 8 ? 4 : 2;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestExpr = candidate.expr;
      }
    }

    const matchedGroup = groupNames.find((g) => {
      if (rule.negative?.some((neg) => neg.test(g))) return false;
      return rule.positive.some((pos) => pos.test(g));
    });

    if (bestExpr || matchedGroup) {
      const shouldSetExpr = Boolean(bestExpr && (params.overwriteExisting || !existingExprValid));
      nextBindings[rule.moodKey] = {
        ...existing,
        ...(shouldSetExpr && bestExpr ? { expressionName: bestExpr.name } : {}),
        ...(matchedGroup && !existing?.motionGroup ? { motionGroup: matchedGroup, motionIndex: 0 } : {}),
      };
    }
  }

  // Ensure Idle motion group is bound to neutral when present (never binding an arbitrary non-neutral expression)
  const idleGroup = groupNames.find((g) => /^(idle|default|normal)$/i.test(g) || /idle/i.test(g));
  if (idleGroup && !nextBindings.neutral?.motionGroup) {
    nextBindings.neutral = {
      ...nextBindings.neutral,
      motionGroup: idleGroup,
      motionIndex: 0,
    };
  }

  return nextBindings;
}

export function resolveGimmickDisplayLabel(
  action: Live2dQuickAction,
  displayLabels?: Record<string, string> | null
): string {
  const fromId = displayLabels?.[action.id]?.trim();
  if (fromId) return fromId;
  if (action.expressionName) {
    const fromExpr = displayLabels?.[`expr:${action.expressionName}`]?.trim();
    if (fromExpr) return fromExpr;
  }
  return action.label;
}

export function resolveExpressionDisplayLabel(
  expressionName: string,
  quickActions?: Live2dQuickAction[] | null,
  displayLabels?: Record<string, string> | null
): string {
  const direct = displayLabels?.[`expr:${expressionName}`]?.trim();
  if (direct) return direct;
  const linkedAction = (quickActions ?? []).find(
    (a) => a.expressionName && a.expressionName.toLowerCase() === expressionName.toLowerCase()
  );
  if (linkedAction) {
    const fromAction = displayLabels?.[linkedAction.id]?.trim();
    if (fromAction) return fromAction;
  }
  return expressionName;
}

export interface ParsedLlmGimmickPayload {
  labels: Record<string, string>;
  moods: Partial<Record<BuiltInMoodKey, string>>;
}

const VALID_MOOD_KEYS: ReadonlySet<string> = new Set([
  'neutral',
  'happy',
  'shy',
  'sad',
  'angry',
  'surprised',
]);

export const DEFAULT_GIMMICK_LLM_CHUNK_SIZE = 7;
export const DEFAULT_GIMMICK_LLM_REINFORCE_CHUNK_SIZE = 4;
export const MIN_GIMMICK_LLM_MAX_TOKENS = 1024;
export const MAX_GIMMICK_LLM_MAX_TOKENS = 2048;
export const DEFAULT_GIMMICK_LLM_FIRST_CHUNK_TIMEOUT_MS = 50_000;
export const DEFAULT_GIMMICK_LLM_CHUNK_TIMEOUT_MS = 38_000;

export type GimmickTranslationFallbackReason =
  | 'timeout'
  | 'aborted'
  | 'parse_error'
  | 'unavailable';

export interface TranslatePackGimmicksProgress {
  currentChunk: number;
  totalChunks: number;
  message: string;
}

const LLM_PLACEHOLDER_LABELS: ReadonlySet<string> = new Set([
  '한국어',
  '한국어 표시명',
  '한국어 버튼명',
  '자연스러운 한국어 버튼명',
  '자연스러운 한국어 표시명',
  '순수 한국어 버튼명',
  '순수 한국어 표시명',
  '한국어 번역',
  '번역',
  '번역명',
]);

type LlmLabelRejectedCallback = (
  key: string,
  cleanedValue: string,
  hasCjkOrKana: boolean
) => void;

function resolveParsedLabelKey(
  rawKey: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>
): string | null {
  const trimmed = rawKey.trim().replace(/^#/, '');
  if (!trimmed) return null;
  if (indexToKey?.has(trimmed)) {
    const mapped = indexToKey.get(trimmed)!;
    if (!allowedKeys || allowedKeys.has(mapped)) return mapped;
  }
  if (allowedKeys) {
    return allowedKeys.has(trimmed) ? trimmed : null;
  }
  return trimmed;
}

function stripEchoComparisonSymbols(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\s_\-·.,:;!?'"`“”‘’()（）[\]【】{}<>~/\\|+*=&#@^%$]+/g, '')
    .toLowerCase();
}

function cleanParsedLlmLabelValue(rawValue: string): string {
  let working = rawValue.trim();
  if (!working) return '';
  // Handle `원문 -> 번역` or `원문 → 번역` echoes by taking the translated target side
  const arrowIdx = Math.max(working.lastIndexOf('->'), working.lastIndexOf('→'));
  if (arrowIdx >= 0) {
    const rhs = working.slice(arrowIdx + (working[arrowIdx] === '-' ? 2 : 1)).trim();
    if (rhs) working = rhs;
  }
  working = working
    .replace(/^[*`"'“”‘’]+/, '')
    .replace(/[*`"'“”‘’,;]+$/, '')
    .trim();
  const clean = sanitizeGimmickDisplayLabel(working);
  if (!clean || LLM_PLACEHOLDER_LABELS.has(clean)) return '';
  return clean;
}

/**
 * Strictly validates an LLM-translated gimmick label before acceptance.
 * Rejects any output containing CJK ideographs/Japanese kana, lacking Hangul,
 * repeating a pure shortcut key code, echoing the raw source, or matching a placeholder.
 */
export function validateLlmTranslatedLabel(
  candidate: string,
  rawSource?: string
): string | null {
  const clean = cleanParsedLlmLabelValue(candidate);
  if (!clean) return null;
  if (UNTRANSLATED_CJK_KANA_RE.test(clean)) return null;
  if (!HANGUL_RE.test(clean)) return null;
  if (PURE_KEY_CODE_RE.test(clean)) return null;
  if (LLM_PLACEHOLDER_LABELS.has(clean)) return null;
  if (rawSource && rawSource.trim()) {
    const rawTrimmed = rawSource.trim();
    if (clean.toLowerCase() === rawTrimmed.toLowerCase()) return null;
    const cleanStripped = stripEchoComparisonSymbols(clean);
    const rawStripped = stripEchoComparisonSymbols(rawTrimmed);
    if (cleanStripped && rawStripped && cleanStripped === rawStripped) {
      return null;
    }
  }
  return clean;
}

function acceptParsedLlmLabel(
  resolvedKey: string,
  rawValue: string,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): string | null {
  const cleaned = cleanParsedLlmLabelValue(rawValue);
  if (!cleaned) {
    onRejected?.(resolvedKey, '', false);
    return null;
  }
  const rawSource = keyToRawSource?.get(resolvedKey);
  const validated = validateLlmTranslatedLabel(cleaned, rawSource);
  if (!validated) {
    onRejected?.(resolvedKey, cleaned, UNTRANSLATED_CJK_KANA_RE.test(cleaned));
    return null;
  }
  return validated;
}

function tryParseLineBasedGimmickPayload(
  source: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  strictEqualsOnly = false,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  if (!source || !source.trim()) return null;
  const labels: Record<string, string> = {};
  const lines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```')) continue;
    if (line === '{' || line === '}' || line === '[' || line === ']') continue;
    const stripped = line.replace(/^(?:[-*•]\s*)/, '').trim();
    if (!stripped) continue;

    let rawKey = '';
    let rawVal = '';

    // 1) Strict `번호=번역` (or `#번호=번역`)
    const numEq = /^#?(\d{1,3})\s*=\s*(.+)$/.exec(stripped);
    if (numEq) {
      rawKey = numEq[1];
      rawVal = numEq[2];
    } else if (!strictEqualsOnly) {
      // 2) `번호: 번역`, `번호：번역`, `번호) 번역`, `번호. 번역`
      const numDelim = /^#?(\d{1,3})\s*(?::|：|\)|\.)\s*(.+)$/.exec(stripped);
      if (numDelim) {
        rawKey = numDelim[1];
        rawVal = numDelim[2];
      } else {
        // 3) Explicit `key=번역` or `key: 번역` when allowedKeys matches
        const keyDelim = /^([A-Za-z0-9_.:-]+)\s*(?:=|:|：)\s*(.+)$/.exec(stripped);
        if (keyDelim && allowedKeys?.has(keyDelim[1])) {
          rawKey = keyDelim[1];
          rawVal = keyDelim[2];
        }
      }
    }

    if (!rawKey || !rawVal) continue;
    const resolvedKey = resolveParsedLabelKey(rawKey, allowedKeys, indexToKey);
    if (!resolvedKey) continue;
    const cleanVal = acceptParsedLlmLabel(resolvedKey, rawVal, keyToRawSource, onRejected);
    if (!cleanVal) continue;
    labels[resolvedKey] = cleanVal;
  }

  if (Object.keys(labels).length === 0) return null;
  return { labels, moods: {} };
}

function isResolvedKoreanExistingLabel(label: string | undefined): label is string {
  if (!label) return false;
  const trimmed = label.trim();
  if (!trimmed) return false;
  if (PURE_KEY_CODE_RE.test(trimmed)) return false;
  return HANGUL_RE.test(trimmed) && !UNTRANSLATED_CJK_KANA_RE.test(trimmed);
}

function isCompleteKoreanOfflineLabel(label: string | undefined): label is string {
  if (!label) return false;
  const trimmed = label.trim();
  if (!trimmed) return false;
  if (PURE_KEY_CODE_RE.test(trimmed)) return false;
  return (
    HANGUL_RE.test(trimmed) &&
    !UNTRANSLATED_CJK_KANA_RE.test(trimmed) &&
    !UNTRANSLATED_LATIN_WORD_RE.test(trimmed)
  );
}

function readJsonStringToken(src: string, startQuoteIdx: number): { value: string; nextIdx: number } | null {
  if (src[startQuoteIdx] !== '"') return null;
  let i = startQuoteIdx + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const rawToken = src.slice(startQuoteIdx, i + 1);
      try {
        const parsed = JSON.parse(rawToken) as unknown;
        if (typeof parsed === 'string') {
          return { value: parsed, nextIdx: i + 1 };
        }
      } catch {
        return null;
      }
      return null;
    }
    i += 1;
  }
  return null;
}

function skipWhitespaceAndCommas(src: string, startIdx: number): number {
  let i = startIdx;
  while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r' || src[i] === '\n' || src[i] === ',')) {
    i += 1;
  }
  return i;
}

function skipNestedJsonValue(src: string, startIdx: number): number {
  const open = src[startIdx];
  const close = open === '{' ? '}' : open === '[' ? ']' : '';
  if (!close) return startIdx;
  let depth = 0;
  let i = startIdx;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"') {
      const strTok = readJsonStringToken(src, i);
      if (!strTok) return src.length;
      i = strTok.nextIdx;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return src.length;
}

function extractCompletedStringPairsFromObjectStart(
  src: string,
  openBraceIdx: number
): { pairs: Array<[string, string]>; endIdx: number } {
  const pairs: Array<[string, string]> = [];
  if (src[openBraceIdx] !== '{') return { pairs, endIdx: openBraceIdx };
  let i = openBraceIdx + 1;
  while (i < src.length) {
    i = skipWhitespaceAndCommas(src, i);
    if (i >= src.length) break;
    if (src[i] === '}') {
      return { pairs, endIdx: i + 1 };
    }
    if (src[i] !== '"') {
      i += 1;
      continue;
    }
    const keyTok = readJsonStringToken(src, i);
    if (!keyTok) break;
    let colonIdx = keyTok.nextIdx;
    while (colonIdx < src.length && /\s/.test(src[colonIdx])) colonIdx += 1;
    if (src[colonIdx] !== ':') {
      i = keyTok.nextIdx;
      continue;
    }
    let valIdx = colonIdx + 1;
    while (valIdx < src.length && /\s/.test(src[valIdx])) valIdx += 1;
    if (valIdx >= src.length) break;
    if (src[valIdx] === '"') {
      const valTok = readJsonStringToken(src, valIdx);
      if (!valTok) break; // Truncated string value — stop safely without emitting partial value
      pairs.push([keyTok.value, valTok.value]);
      i = valTok.nextIdx;
    } else if (src[valIdx] === '{' || src[valIdx] === '[') {
      i = skipNestedJsonValue(src, valIdx);
    } else {
      // Primitive (number/boolean/null) — advance to next comma or closing brace
      while (valIdx < src.length && src[valIdx] !== ',' && src[valIdx] !== '}') valIdx += 1;
      i = valIdx;
    }
  }
  return { pairs, endIdx: src.length };
}

function recoverPartialJsonGimmickPayload(
  source: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  const labels: Record<string, string> = {};
  const moods: Partial<Record<BuiltInMoodKey, string>> = {};

  const labelsHeaderMatch = /"labels"\s*:\s*\{/i.exec(source);
  if (labelsHeaderMatch) {
    const labelsBraceIdx = labelsHeaderMatch.index + labelsHeaderMatch[0].length - 1;
    const { pairs, endIdx } = extractCompletedStringPairsFromObjectStart(source, labelsBraceIdx);
    for (const [k, v] of pairs) {
      if (k === '키' && (v === '한국어' || v === '한국어 표시명')) continue;
      const resolvedKey = resolveParsedLabelKey(k, allowedKeys, indexToKey);
      if (!resolvedKey) continue;
      const clean = acceptParsedLlmLabel(resolvedKey, v, keyToRawSource, onRejected);
      if (clean) labels[resolvedKey] = clean;
    }

    const tailAfterLabels = source.slice(endIdx);
    const moodsHeaderMatch = /"moods"\s*:\s*\{/i.exec(tailAfterLabels);
    if (moodsHeaderMatch) {
      const moodsBraceIdx = moodsHeaderMatch.index + moodsHeaderMatch[0].length - 1;
      const { pairs: moodPairs } = extractCompletedStringPairsFromObjectStart(
        tailAfterLabels,
        moodsBraceIdx
      );
      for (const [mk, mv] of moodPairs) {
        if (VALID_MOOD_KEYS.has(mk) && mv.trim()) {
          moods[mk as BuiltInMoodKey] = mv.trim();
        }
      }
    }

    if (Object.keys(labels).length > 0 || Object.keys(moods).length > 0) {
      return { labels, moods };
    }
    return null;
  }

  const firstBrace = source.indexOf('{');
  if (firstBrace === -1) return null;
  const { pairs } = extractCompletedStringPairsFromObjectStart(source, firstBrace);
  for (const [k, v] of pairs) {
    if (k === 'labels' || k === 'moods') continue;
    if (k === '키' && (v === '한국어' || v === '한국어 표시명')) continue;
    const resolvedKey = resolveParsedLabelKey(k, allowedKeys, indexToKey);
    if (!resolvedKey) continue;
    const clean = acceptParsedLlmLabel(resolvedKey, v, keyToRawSource, onRejected);
    if (clean) labels[resolvedKey] = clean;
  }
  if (Object.keys(labels).length > 0) {
    return { labels, moods };
  }
  return null;
}

function tryParseJsonCandidates(
  source: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  if (!source) return null;
  const fencedClosed = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const fencedUnclosed = !fencedClosed ? source.match(/```(?:json)?\s*([\s\S]*)$/i) : null;
  const candidates: string[] = [];
  if (fencedClosed?.[1]) candidates.push(fencedClosed[1].trim());
  if (fencedUnclosed?.[1]) candidates.push(fencedUnclosed[1].trim());
  const first = source.indexOf('{');
  const last = source.lastIndexOf('}');
  if (first !== -1 && last > first) {
    candidates.push(source.slice(first, last + 1));
  }

  let parsedAnyValidJsonObject = false;

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      parsedAnyValidJsonObject = true;
      const obj = parsed as Record<string, unknown>;
      const labels: Record<string, string> = {};
      const moods: Partial<Record<BuiltInMoodKey, string>> = {};

      // Structured `{ labels: {...}, moods: {...} }` format
      if (obj.labels && typeof obj.labels === 'object' && !Array.isArray(obj.labels)) {
        for (const [k, v] of Object.entries(obj.labels as Record<string, unknown>)) {
          const resolvedKey = resolveParsedLabelKey(k, allowedKeys, indexToKey);
          if (!resolvedKey) continue;
          if (typeof v === 'string' && v.trim()) {
            const clean = acceptParsedLlmLabel(resolvedKey, v, keyToRawSource, onRejected);
            if (clean) labels[resolvedKey] = clean;
          }
        }
        if (obj.moods && typeof obj.moods === 'object' && !Array.isArray(obj.moods)) {
          for (const [mk, mv] of Object.entries(obj.moods as Record<string, unknown>)) {
            if (VALID_MOOD_KEYS.has(mk) && typeof mv === 'string' && mv.trim()) {
              moods[mk as BuiltInMoodKey] = mv.trim();
            }
          }
        }
        if (Object.keys(labels).length > 0 || Object.keys(moods).length > 0) {
          return { labels, moods };
        }
      }

      // Backward-compatible flat `{ "actionId": "한국어 라벨" }` or `{ "1": "한국어 라벨" }` format
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'labels' || k === 'moods') continue;
        const resolvedKey = resolveParsedLabelKey(k, allowedKeys, indexToKey);
        if (!resolvedKey) continue;
        if (typeof v === 'string' && v.trim()) {
          const clean = acceptParsedLlmLabel(resolvedKey, v, keyToRawSource, onRejected);
          if (clean) labels[resolvedKey] = clean;
        }
      }
      if (Object.keys(labels).length > 0) {
        return { labels, moods };
      }
    } catch {
      // Try next candidate or partial recovery below
    }
  }

  if (parsedAnyValidJsonObject) {
    return null;
  }

  // Partial JSON recovery path when response is truncated mid-output
  const partialTarget = fencedClosed?.[1]?.trim() || fencedUnclosed?.[1]?.trim() || source;
  return recoverPartialJsonGimmickPayload(
    partialTarget,
    allowedKeys,
    indexToKey,
    keyToRawSource,
    onRejected
  );
}

function tryParseStructuredOrLinePayload(
  source: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  strictLineEqualsOnly = false,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  if (!source || !source.trim()) return null;
  if (source.includes('{')) {
    const fromJson = tryParseJsonCandidates(
      source,
      allowedKeys,
      indexToKey,
      keyToRawSource,
      onRejected
    );
    if (fromJson) return fromJson;
  }
  return tryParseLineBasedGimmickPayload(
    source,
    allowedKeys,
    indexToKey,
    strictLineEqualsOnly,
    keyToRawSource,
    onRejected
  );
}

/**
 * Safely attempts to recover explicit JSON objects or strict `번호=한국어` lines from
 * reasoning (`res.thinking`) text when `res.text` is empty. Every recovered value must
 * still pass `validateLlmTranslatedLabel`.
 */
export function tryRecoverLlmGimmickPayloadFromThinking(
  thinking: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  if (!thinking || !thinking.trim()) return null;

  // 1) Fenced JSON or strict-equals code blocks (scan from last block backward)
  const fenceMatches = Array.from(
    thinking.matchAll(/```(?:json|text|txt)?\s*([\s\S]*?)(?:```|$)/gi)
  );
  for (let i = fenceMatches.length - 1; i >= 0; i -= 1) {
    const body = fenceMatches[i][1]?.trim();
    if (!body) continue;
    if (body.includes('{')) {
      const fromJson = tryParseJsonCandidates(
        body,
        allowedKeys,
        indexToKey,
        keyToRawSource,
        onRejected
      );
      if (fromJson && Object.keys(fromJson.labels).length > 0) return fromJson;
    }
    const fromLines = tryParseLineBasedGimmickPayload(
      body,
      allowedKeys,
      indexToKey,
      true,
      keyToRawSource,
      onRejected
    );
    if (fromLines && Object.keys(fromLines.labels).length > 0) return fromLines;
  }

  // 2) Structured `{"labels": ...}` block inside thinking
  const structuredIdx = thinking.search(/\{\s*"labels"\s*:/i);
  if (structuredIdx >= 0) {
    const fromStructured = tryParseJsonCandidates(
      thinking.slice(structuredIdx),
      allowedKeys,
      indexToKey,
      keyToRawSource,
      onRejected
    );
    if (fromStructured && Object.keys(fromStructured.labels).length > 0) {
      return fromStructured;
    }
  }

  // 3) Explicit JSON object inside thinking (prefer final `{...}` object)
  const bracePositions: number[] = [];
  for (let idx = thinking.indexOf('{'); idx !== -1; idx = thinking.indexOf('{', idx + 1)) {
    bracePositions.push(idx);
  }
  for (let i = bracePositions.length - 1; i >= 0; i -= 1) {
    const slice = thinking.slice(bracePositions[i]);
    const fromBrace = tryParseJsonCandidates(
      slice,
      allowedKeys,
      indexToKey,
      keyToRawSource,
      onRejected
    );
    if (fromBrace && Object.keys(fromBrace.labels).length > 0) {
      return fromBrace;
    }
  }

  // 4) Strict `번호=한국어` lines only (never numbered prose lists like `1. ...`)
  const fromStrictLines = tryParseLineBasedGimmickPayload(
    thinking,
    allowedKeys,
    indexToKey,
    true,
    keyToRawSource,
    onRejected
  );
  if (fromStrictLines && Object.keys(fromStrictLines.labels).length > 0) {
    return fromStrictLines;
  }
  return null;
}

/**
 * Parses LLM translation output across line-based `번호=한국어 표시명` / `번호: 한국어 표시명`,
 * flat JSON, nested `{ labels, moods }` JSON, and truncated JSON while stripping closed and
 * unclosed `<think>` / `<thought>` reasoning blocks.
 */
export function tryParseLlmGimmickPayload(
  text: string,
  allowedKeys?: ReadonlySet<string>,
  indexToKey?: ReadonlyMap<string, string>,
  keyToRawSource?: ReadonlyMap<string, string>,
  onRejected?: LlmLabelRejectedCallback
): ParsedLlmGimmickPayload | null {
  if (!text || !text.trim()) return null;

  // 1) Strip closed <think>...</think> and <thought>...</thought> blocks
  let cleaned = text.replace(/<(?:think|thought)\b[^>]*>[\s\S]*?<\/(?:think|thought)>/gi, '').trim();

  // 2) Handle stray closing </think> or </thought> (when chat template prefixed opening tag)
  const strayCloseMatch = cleaned.match(/[\s\S]*<\/(?:think|thought)>/i);
  if (strayCloseMatch) {
    cleaned = cleaned.slice(strayCloseMatch[0].length).trim();
  }

  // 3) Strip unclosed trailing <think>... or <thought>... block
  const unclosedTagMatch = /<(?:think|thought)\b[^>]*>/i.exec(cleaned);
  if (!unclosedTagMatch) {
    return tryParseStructuredOrLinePayload(
      cleaned,
      allowedKeys,
      indexToKey,
      false,
      keyToRawSource,
      onRejected
    );
  }

  const beforeUnclosed = cleaned.slice(0, unclosedTagMatch.index).trim();
  if (beforeUnclosed) {
    const parsedBefore = tryParseStructuredOrLinePayload(
      beforeUnclosed,
      allowedKeys,
      indexToKey,
      false,
      keyToRawSource,
      onRejected
    );
    if (parsedBefore) return parsedBefore;
  }

  // 4) Fallback: if an unclosed <think>/<thought> preceded an explicit JSON or `번호=번역` payload, recover only explicit payload
  const insideUnclosed = cleaned.slice(unclosedTagMatch.index + unclosedTagMatch[0].length).trim();
  if (!insideUnclosed) return null;
  return tryRecoverLlmGimmickPayloadFromThinking(
    insideUnclosed,
    allowedKeys,
    indexToKey,
    keyToRawSource,
    onRejected
  );
}

function isMeaningfulExistingLabel(
  existing: string | undefined,
  rawText: string,
  originalCode: string
): existing is string {
  if (!existing) return false;
  const trimmed = existing.trim();
  if (!trimmed) return false;
  if (PURE_KEY_CODE_RE.test(trimmed)) return false;
  if (UNTRANSLATED_CJK_KANA_RE.test(trimmed)) return false;
  if (trimmed.toLowerCase() === originalCode.trim().toLowerCase()) return false;
  if (trimmed.toLowerCase() === rawText.trim().toLowerCase() && PURE_KEY_CODE_RE.test(rawText.trim())) {
    return false;
  }
  return true;
}

function isTimeoutErrorLike(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /__CHUNK_TIMEOUT__|timeout|timed?\s*out|etimedout|시간.*초과/i.test(err.message);
}

export interface TranslatePackGimmicksResult {
  displayLabels: Record<string, string>;
  moodBindings: Record<string, Live2dMoodBinding>;
  translatedCount: number;
  usedLlm: boolean;
  llmTranslatedCount: number;
  offlineFallbackCount: number;
  skippedResolvedCount: number;
  cjkRejectedCount: number;
  remainingUntranslatedCount: number;
  completedChunks: number;
  totalChunks: number;
  aborted?: boolean;
  fallbackReason?: GimmickTranslationFallbackReason;
}

export function formatGimmickTranslationToast(
  res: TranslatePackGimmicksResult,
  mappedMoodCount: number
): { message: string; tone: 'success' | 'warning' } {
  const remainingCount = Math.max(0, res.remainingUntranslatedCount ?? 0);
  const rejectedCount = Math.max(0, res.cjkRejectedCount ?? 0);
  const hasUntranslated = remainingCount > 0 || rejectedCount > 0;
  const unresolvedCount = remainingCount > 0 ? remainingCount : rejectedCount;

  if (res.fallbackReason === 'aborted') {
    if (res.llmTranslatedCount > 0) {
      if (hasUntranslated) {
        return {
          message: `기믹 이름 번역을 취소했습니다. 완료된 AI 번역 ${res.llmTranslatedCount}개는 반영했고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
          tone: 'warning',
        };
      }
      const tail =
        res.offlineFallbackCount > 0
          ? `나머지 ${res.offlineFallbackCount}개는 오프라인 사전으로 보충했습니다.`
          : '나머지 기존 표시명은 유지했습니다.';
      return {
        message: `기믹 이름 번역을 취소했습니다. 완료된 AI 번역 ${res.llmTranslatedCount}개는 반영하고 ${tail}`,
        tone: 'warning',
      };
    }
    if (hasUntranslated) {
      return {
        message: `기믹 이름 번역을 취소했습니다. AI 번역 0개이며 미번역 ${unresolvedCount}개가 남아 있습니다.`,
        tone: 'warning',
      };
    }
    return {
      message: '기믹 이름 번역을 취소했습니다. 기존 표시명과 오프라인 결과를 유지합니다.',
      tone: 'warning',
    };
  }

  const isIncompleteLlm =
    res.llmTranslatedCount > 0 &&
    (Boolean(res.fallbackReason) ||
      hasUntranslated ||
      (res.totalChunks > 0 && res.completedChunks < res.totalChunks));

  if (isIncompleteLlm) {
    const reasonPrefix =
      res.fallbackReason === 'timeout'
        ? '일부 구간에서 AI 응답 시간이 초과되어'
        : res.fallbackReason === 'unavailable'
          ? '중간에 AI 연결이 끊겨'
          : rejectedCount > 0
            ? '일부 항목에 한자나 미번역 문구가 남아'
            : res.fallbackReason === 'parse_error'
              ? '일부 AI 응답 형식을 해석하지 못해'
              : hasUntranslated
                ? '일부 항목이 번역되지 않아'
                : '일부 구간만 완료되어';

    if (hasUntranslated) {
      return {
        message: `${reasonPrefix} AI 번역 ${res.llmTranslatedCount}개를 반영했고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
        tone: 'warning',
      };
    }

    const tail =
      res.offlineFallbackCount > 0
        ? `나머지 ${res.offlineFallbackCount}개는 오프라인 사전으로 보충했습니다.`
        : '나머지 기존 표시명은 유지했습니다.';
    return {
      message: `${reasonPrefix} AI 번역 ${res.llmTranslatedCount}개를 반영하고 ${tail}`,
      tone: 'warning',
    };
  }

  if (res.llmTranslatedCount > 0 && !hasUntranslated) {
    if (res.offlineFallbackCount > 0) {
      return {
        message: `AI 번역 ${res.llmTranslatedCount}개와 오프라인 사전 ${res.offlineFallbackCount}개를 반영하고 대화 감정 ${mappedMoodCount}종을 자동 연결했습니다.`,
        tone: 'success',
      };
    }
    return {
      message: `AI 번역으로 기믹 ${res.llmTranslatedCount}개 표시명을 반영하고 대화 감정 ${mappedMoodCount}종을 자동 연결했습니다.`,
      tone: 'success',
    };
  }

  if (res.fallbackReason === 'timeout') {
    if (hasUntranslated) {
      const offlinePart =
        res.translatedCount > 0 ? `와 오프라인 사전 ${res.translatedCount}개` : '';
      return {
        message: `AI 응답 시간이 초과되어 AI 번역 0개${offlinePart}만 반영되었고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
        tone: 'warning',
      };
    }
    return {
      message: `AI 응답 시간이 초과되어 오프라인 사전으로 전환했습니다. 기믹 ${res.translatedCount}개와 감정 ${mappedMoodCount}종을 반영했습니다.`,
      tone: 'warning',
    };
  }
  if (res.fallbackReason === 'parse_error') {
    if (hasUntranslated) {
      const offlinePart =
        res.translatedCount > 0 ? `와 오프라인 사전 ${res.translatedCount}개` : '';
      return {
        message: `AI 번역 응답 형식을 해석하지 못해 AI 번역 0개${offlinePart}만 반영되었고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
        tone: 'warning',
      };
    }
    return {
      message: `AI 번역 응답 형식을 해석하지 못해 오프라인 사전으로 전환했습니다. 기믹 ${res.translatedCount}개와 감정 ${mappedMoodCount}종을 반영했습니다.`,
      tone: 'warning',
    };
  }
  if (res.fallbackReason === 'unavailable') {
    if (hasUntranslated) {
      const offlinePart =
        res.translatedCount > 0 ? `와 오프라인 사전 ${res.translatedCount}개` : '';
      return {
        message: `AI 모델을 사용할 수 없어 AI 번역 0개${offlinePart}만 반영되었고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
        tone: 'warning',
      };
    }
    return {
      message: `AI 모델을 사용할 수 없어 오프라인 사전으로 전환했습니다. 기믹 ${res.translatedCount}개와 감정 ${mappedMoodCount}종을 반영했습니다.`,
      tone: 'warning',
    };
  }

  if (hasUntranslated) {
    const offlinePart =
      res.translatedCount > 0 ? `와 오프라인 사전 ${res.translatedCount}개` : '';
    return {
      message: `AI 번역 0개${offlinePart}만 반영되었고 미번역 ${unresolvedCount}개가 남아 있습니다.`,
      tone: 'warning',
    };
  }

  return {
    message: `오프라인 사전으로 기믹 ${res.translatedCount}개 표시명을 반영하고 대화 감정 ${mappedMoodCount}종을 자동 연결했습니다.`,
    tone: 'success',
  };
}

function buildGimmickChunkJsonSchema(itemCount: number): Record<string, unknown> {
  const properties: Record<string, { type: 'string' }> = {};
  const required: string[] = [];
  for (let i = 1; i <= itemCount; i += 1) {
    const key = String(i);
    properties[key] = { type: 'string' };
    required.push(key);
  }
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function computeGimmickChunkMaxTokens(itemCount: number, isReinforcePass = false): number {
  const estimated = isReinforcePass ? itemCount * 192 + 768 : itemCount * 160 + 512;
  return Math.min(MAX_GIMMICK_LLM_MAX_TOKENS, Math.max(MIN_GIMMICK_LLM_MAX_TOKENS, estimated));
}

const GIMMICK_JSON_SYSTEM_PROMPT =
  'Live2D 아바타 표정·의상·소품 이름 한국어 번역기입니다. 입력의 각 번호 키마다 한자·일본어 가나·영어·괄호·설명 없이 자연스럽고 짧은 순수 한국어 버튼명만 값으로 채운 JSON 객체를 즉시 출력하세요.';

const GIMMICK_PLAIN_SYSTEM_PROMPT =
  'Live2D 아바타 표정·의상·소품 이름 한국어 번역기입니다. 생각 과정, 설명, 코드블록, 괄호, 한자·일본어 가나·영어 없이 각 줄을 `번호=자연스러운 한국어 버튼명` 형식으로만 즉시 출력하세요.';

const GIMMICK_REINFORCE_JSON_SYSTEM_PROMPT =
  'Live2D 아바타 기믹 이름 한국어 보강 번역기입니다. 한자·일본어 가나·영어를 한 글자도 남기지 말고, 각 번호 키마다 자연스럽고 짧은 순수 한국어 버튼명만 담은 JSON 객체를 즉시 출력하세요.';

const GIMMICK_REINFORCE_PLAIN_SYSTEM_PROMPT =
  'Live2D 아바타 기믹 이름 한국어 보강 번역기입니다. 한자·일본어 가나·영어·설명·괄호를 한 글자도 남기지 말고 각 줄을 `번호=순수 한국어 버튼명` 형식으로만 즉시 출력하세요.';

type GimmickLlmChatFn = (req: {
  system: string;
  messages: Array<{ role: 'user'; content: string }>;
  runtime?: CompanionLlmRuntime;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}) => Promise<{ text: string; thinking?: string }>;

async function invokeGimmickLlmChunk(params: {
  chatFn: GimmickLlmChatFn;
  system: string;
  userContent: string;
  runtime: CompanionLlmRuntime;
  jsonSchema?: Record<string, unknown>;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  externalSignal?: AbortSignal;
}): Promise<
  | { ok: true; res: { text: string; thinking?: string } }
  | { ok: false; kind: 'aborted' | 'timeout' | 'error'; error?: unknown }
> {
  if (params.externalSignal?.aborted) {
    return { ok: false, kind: 'aborted' };
  }

  const chunkController = new AbortController();
  let timedOut = false;
  let userAborted = Boolean(params.externalSignal?.aborted);
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const onExternalAbort = () => {
    userAborted = true;
    chunkController.abort(params.externalSignal?.reason ?? new Error('aborted'));
  };

  if (params.externalSignal) {
    if (params.externalSignal.aborted) {
      userAborted = true;
      chunkController.abort(params.externalSignal.reason ?? new Error('aborted'));
    } else {
      params.externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    const res = await new Promise<{ text: string; thinking?: string }>((resolve, reject) => {
      const onChunkAbort = () => {
        reject(new Error(userAborted ? '__USER_ABORTED__' : '__CHUNK_TIMEOUT__'));
      };
      if (chunkController.signal.aborted) {
        onChunkAbort();
        return;
      }
      chunkController.signal.addEventListener('abort', onChunkAbort, { once: true });
      timerId = setTimeout(() => {
        timedOut = true;
        chunkController.abort(new Error('timeout'));
      }, params.timeoutMs);

      Promise.resolve(
        params.chatFn({
          system: params.system,
          messages: [{ role: 'user', content: params.userContent }],
          runtime: params.runtime,
          ...(params.jsonSchema ? { jsonSchema: params.jsonSchema } : {}),
          temperature: params.temperature,
          maxTokens: params.maxTokens,
          timeoutMs: params.timeoutMs,
          signal: chunkController.signal,
        })
      ).then(
        (val) => {
          chunkController.signal.removeEventListener('abort', onChunkAbort);
          resolve(val);
        },
        (err) => {
          chunkController.signal.removeEventListener('abort', onChunkAbort);
          reject(err);
        }
      );
    });

    if (userAborted || params.externalSignal?.aborted) {
      return { ok: false, kind: 'aborted' };
    }
    return { ok: true, res };
  } catch (err) {
    if (
      userAborted ||
      params.externalSignal?.aborted ||
      (err instanceof Error && err.message === '__USER_ABORTED__')
    ) {
      return { ok: false, kind: 'aborted', error: err };
    }
    if (timedOut || isTimeoutErrorLike(err)) {
      return { ok: false, kind: 'timeout', error: err };
    }
    return { ok: false, kind: 'error', error: err };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (params.externalSignal) {
      params.externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function parseGimmickChunkResponse(
  res: { text?: string; thinking?: string } | null | undefined,
  chunkKeySet: ReadonlySet<string>,
  indexToKey: ReadonlyMap<string, string>,
  keyToRawSource: ReadonlyMap<string, string>
): {
  parsed: ParsedLlmGimmickPayload | null;
  rejectedCjkKeys: Set<string>;
  rejectedOtherKeys: Set<string>;
} {
  const rejectedCjkKeys = new Set<string>();
  const rejectedOtherKeys = new Set<string>();
  const onRejected: LlmLabelRejectedCallback = (key, _cleaned, hasCjkOrKana) => {
    if (hasCjkOrKana) rejectedCjkKeys.add(key);
    else rejectedOtherKeys.add(key);
  };

  let parsed = tryParseLlmGimmickPayload(
    res?.text ?? '',
    chunkKeySet,
    indexToKey,
    keyToRawSource,
    onRejected
  );

  if ((!parsed || Object.keys(parsed.labels).length === 0) && res?.thinking?.trim()) {
    const fromThinking = tryRecoverLlmGimmickPayloadFromThinking(
      res.thinking,
      chunkKeySet,
      indexToKey,
      keyToRawSource,
      onRejected
    );
    if (fromThinking && Object.keys(fromThinking.labels).length > 0) {
      parsed = fromThinking;
    }
  }

  return { parsed, rejectedCjkKeys, rejectedOtherKeys };
}

/**
 * Batch-translates Live2D quick action & expression display labels to Korean via
 * `window.rona.llm.chat` (using existing `llm` permission only) with selective
 * pre-filtering, JSON Schema structured output (with automatic plain-line fallback),
 * reasoning-safe token budget (1024..2048), `res.thinking` auxiliary recovery,
 * strict CJK/kana/echo validation, 1-pass reinforcement retry for missing/rejected items,
 * external AbortSignal cancellation, existing-label protection, and post-pass 6-emotion inference.
 */
export async function translatePackGimmickLabels(params: {
  quickActions: Live2dQuickAction[];
  expressions: Live2dExpressionEntry[];
  motionGroups?: Record<string, string[]>;
  existingLabels?: Record<string, string>;
  existingBindings?: Record<string, Live2dMoodBinding>;
  keyTxtEntries?: GimmickKeyTxtEntry[];
  cdi3ParameterDisplayNames?: Record<string, string>;
  runtime?: CompanionLlmRuntime;
  chunkSize?: number;
  firstChunkTimeoutMs?: number;
  chunkTimeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: TranslatePackGimmicksProgress) => void;
  llmChatFn?: GimmickLlmChatFn;
}): Promise<TranslatePackGimmicksResult> {
  const nextLabels: Record<string, string> = { ...params.existingLabels };
  const keyIndex =
    params.keyTxtEntries && params.keyTxtEntries.length > 0
      ? buildKeyTxtLookupIndex(params.keyTxtEntries)
      : null;

  // Collect translatable source items, preferring matched keyTxt `rawDescription` over shortcut codes
  const sourceItems: Array<{
    key: string;
    rawText: string;
    originalCode: string;
    expressionName?: string;
    fromKeyTxt: boolean;
    existingCandidate?: string;
    offlineTranslation: string;
    resolvedExistingKorean: boolean;
    completeOfflineKorean: boolean;
  }> = [];

  for (const action of params.quickActions) {
    const originalCode = (action.originalLabel ?? action.label).trim();
    const cdi3Name = action.parameterId
      ? params.cdi3ParameterDisplayNames?.[action.parameterId]
      : undefined;
    const matchedEntry = keyIndex
      ? findMatchingKeyTxtEntryForAction(action, keyIndex, cdi3Name)
      : undefined;
    const raw = matchedEntry?.rawDescription?.trim() || originalCode;
    if (!raw) continue;
    const existingCandidate =
      params.existingLabels?.[action.id] ??
      (action.expressionName ? params.existingLabels?.[`expr:${action.expressionName}`] : undefined);
    const offlineTranslation = translateGimmickLabelOffline(raw);
    sourceItems.push({
      key: action.id,
      rawText: raw,
      originalCode,
      expressionName: action.expressionName,
      fromKeyTxt: Boolean(matchedEntry?.rawDescription?.trim()),
      existingCandidate,
      offlineTranslation,
      resolvedExistingKorean: isResolvedKoreanExistingLabel(existingCandidate),
      completeOfflineKorean: isCompleteKoreanOfflineLabel(offlineTranslation),
    });
  }

  for (const expr of params.expressions) {
    const alreadyCovered = sourceItems.some(
      (item) => item.expressionName && item.expressionName.toLowerCase() === expr.name.toLowerCase()
    );
    if (!alreadyCovered) {
      const matchedEntry = keyIndex
        ? findMatchingKeyTxtEntryForExpression(expr.name, keyIndex)
        : undefined;
      const raw = matchedEntry?.rawDescription?.trim() || expr.name;
      const key = `expr:${expr.name}`;
      const existingCandidate = params.existingLabels?.[key];
      const offlineTranslation = translateGimmickLabelOffline(raw);
      sourceItems.push({
        key,
        rawText: raw,
        originalCode: expr.name,
        expressionName: expr.name,
        fromKeyTxt: Boolean(matchedEntry?.rawDescription?.trim()),
        existingCandidate,
        offlineTranslation,
        resolvedExistingKorean: isResolvedKoreanExistingLabel(existingCandidate),
        completeOfflineKorean: isCompleteKoreanOfflineLabel(offlineTranslation),
      });
    }
  }

  const chatFn: GimmickLlmChatFn | null =
    params.llmChatFn ??
    (typeof window !== 'undefined' && typeof window.rona?.llm?.chat === 'function'
      ? (req) => window.rona!.llm.chat(req)
      : null);

  let usedLlm = false;
  let llmTranslatedCount = 0;
  let offlineFallbackCount = 0;
  let skippedResolvedCount = 0;
  let completedChunks = 0;
  let fallbackReason: GimmickTranslationFallbackReason | undefined;
  let aborted = false;
  let disableJsonSchemaForRun = false;
  const llmResults: Record<string, string> = {};
  const llmMoodCandidates: Partial<Record<BuiltInMoodKey, string>> = {};
  const cjkRejectedKeys = new Set<string>();

  // Exclude items that already have valid Korean display labels or complete offline translations
  const translatableForLlm = sourceItems.filter((item) => {
    if (item.resolvedExistingKorean || item.completeOfflineKorean) {
      skippedResolvedCount += 1;
      return false;
    }
    return item.fromKeyTxt || !PURE_KEY_CODE_RE.test(item.rawText);
  });
  const translatableKeySet = new Set(translatableForLlm.map((item) => item.key));

  const chunkSize = Math.max(
    1,
    Math.min(12, Math.round(params.chunkSize ?? DEFAULT_GIMMICK_LLM_CHUNK_SIZE))
  );
  const explicitChunkTimeout =
    params.chunkTimeoutMs !== undefined ? Math.max(50, Math.round(params.chunkTimeoutMs)) : undefined;
  const firstChunkTimeoutMs = Math.max(
    50,
    Math.round(
      params.firstChunkTimeoutMs ??
        explicitChunkTimeout ??
        DEFAULT_GIMMICK_LLM_FIRST_CHUNK_TIMEOUT_MS
    )
  );
  const subsequentChunkTimeoutMs = Math.max(
    50,
    Math.round(explicitChunkTimeout ?? DEFAULT_GIMMICK_LLM_CHUNK_TIMEOUT_MS)
  );

  const totalChunks =
    translatableForLlm.length > 0 ? Math.ceil(translatableForLlm.length / chunkSize) : 0;

  if (translatableForLlm.length > 0 && !chatFn) {
    fallbackReason = 'unavailable';
  }

  const runtime = params.runtime ?? 'auto';

  const executeChunkWithSchemaFallback = async (
    chunk: typeof translatableForLlm,
    timeoutMs: number,
    isReinforcePass: boolean
  ): Promise<
    | {
        status: 'ok';
        parsed: ParsedLlmGimmickPayload | null;
        rejectedCjkKeys: Set<string>;
      }
    | { status: 'aborted' | 'timeout' | 'unavailable' }
  > => {
    const chunkKeySet = new Set<string>();
    const indexToKey = new Map<string, string>();
    const keyToRawSource = new Map<string, string>();
    const numberedLines: string[] = [];

    for (let i = 0; i < chunk.length; i += 1) {
      const item = chunk[i];
      const numKey = String(i + 1);
      chunkKeySet.add(item.key);
      indexToKey.set(numKey, item.key);
      keyToRawSource.set(item.key, item.rawText);
      numberedLines.push(`${numKey}=${item.rawText}`);
    }

    const userContent = numberedLines.join('\n');
    const maxTokens = computeGimmickChunkMaxTokens(chunk.length, isReinforcePass);
    const jsonSystem = isReinforcePass
      ? GIMMICK_REINFORCE_JSON_SYSTEM_PROMPT
      : GIMMICK_JSON_SYSTEM_PROMPT;
    const plainSystem = isReinforcePass
      ? GIMMICK_REINFORCE_PLAIN_SYSTEM_PROMPT
      : GIMMICK_PLAIN_SYSTEM_PROMPT;

    if (!disableJsonSchemaForRun) {
      const primary = await invokeGimmickLlmChunk({
        chatFn: chatFn!,
        system: jsonSystem,
        userContent,
        runtime,
        jsonSchema: buildGimmickChunkJsonSchema(chunk.length),
        temperature: 0.15,
        maxTokens,
        timeoutMs,
        externalSignal: params.signal,
      });

      if (!primary.ok) {
        if (primary.kind === 'aborted') return { status: 'aborted' };
        if (primary.kind === 'timeout') return { status: 'timeout' };
        // Provider error while passing jsonSchema: retry once in plain `번호=한국어` mode
        const plainFallback = await invokeGimmickLlmChunk({
          chatFn: chatFn!,
          system: plainSystem,
          userContent,
          runtime,
          temperature: 0.15,
          maxTokens,
          timeoutMs,
          externalSignal: params.signal,
        });
        if (!plainFallback.ok) {
          if (plainFallback.kind === 'aborted') return { status: 'aborted' };
          if (plainFallback.kind === 'timeout') return { status: 'timeout' };
          return { status: 'unavailable' };
        }
        disableJsonSchemaForRun = true;
        const parsedFb = parseGimmickChunkResponse(
          plainFallback.res,
          chunkKeySet,
          indexToKey,
          keyToRawSource
        );
        return {
          status: 'ok',
          parsed: parsedFb.parsed,
          rejectedCjkKeys: parsedFb.rejectedCjkKeys,
        };
      }

      const primaryParsed = parseGimmickChunkResponse(
        primary.res,
        chunkKeySet,
        indexToKey,
        keyToRawSource
      );
      const rawTextTrimmed = primary.res?.text?.trim() ?? '';
      const isEmptySchemaResponse =
        (!primaryParsed.parsed || Object.keys(primaryParsed.parsed.labels).length === 0) &&
        primaryParsed.rejectedCjkKeys.size === 0 &&
        (!rawTextTrimmed || /^\{\s*\}$/.test(rawTextTrimmed));

      if (!isEmptySchemaResponse) {
        return {
          status: 'ok',
          parsed: primaryParsed.parsed,
          rejectedCjkKeys: primaryParsed.rejectedCjkKeys,
        };
      }

      // Empty response under jsonSchema: automatically fall back once to plain `번호=한국어` mode
      const plainFallback = await invokeGimmickLlmChunk({
        chatFn: chatFn!,
        system: plainSystem,
        userContent,
        runtime,
        temperature: 0.15,
        maxTokens,
        timeoutMs,
        externalSignal: params.signal,
      });
      if (!plainFallback.ok) {
        if (plainFallback.kind === 'aborted') return { status: 'aborted' };
        if (plainFallback.kind === 'timeout') return { status: 'timeout' };
        return { status: 'unavailable' };
      }
      const parsedFb = parseGimmickChunkResponse(
        plainFallback.res,
        chunkKeySet,
        indexToKey,
        keyToRawSource
      );
      return {
        status: 'ok',
        parsed: parsedFb.parsed,
        rejectedCjkKeys: parsedFb.rejectedCjkKeys,
      };
    }

    // Plain mode directly when jsonSchema was disabled after a provider error earlier in this run
    const plainCall = await invokeGimmickLlmChunk({
      chatFn: chatFn!,
      system: plainSystem,
      userContent,
      runtime,
      temperature: 0.15,
      maxTokens,
      timeoutMs,
      externalSignal: params.signal,
    });
    if (!plainCall.ok) {
      if (plainCall.kind === 'aborted') return { status: 'aborted' };
      if (plainCall.kind === 'timeout') return { status: 'timeout' };
      return { status: 'unavailable' };
    }
    const parsedPlain = parseGimmickChunkResponse(
      plainCall.res,
      chunkKeySet,
      indexToKey,
      keyToRawSource
    );
    return {
      status: 'ok',
      parsed: parsedPlain.parsed,
      rejectedCjkKeys: parsedPlain.rejectedCjkKeys,
    };
  };

  if (chatFn && translatableForLlm.length > 0) {
    // Pass 1: Primary chunk loop
    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
      if (params.signal?.aborted) {
        aborted = true;
        fallbackReason = 'aborted';
        break;
      }

      const chunk = translatableForLlm.slice(chunkIdx * chunkSize, (chunkIdx + 1) * chunkSize);
      const activeChunkTimeoutMs =
        chunkIdx === 0 ? firstChunkTimeoutMs : subsequentChunkTimeoutMs;

      params.onProgress?.({
        currentChunk: chunkIdx + 1,
        totalChunks,
        message: `기믹 이름 번역 중 ${chunkIdx + 1}/${totalChunks}`,
      });

      const outcome = await executeChunkWithSchemaFallback(chunk, activeChunkTimeoutMs, false);
      if (outcome.status !== 'ok') {
        if (outcome.status === 'aborted') {
          aborted = true;
          fallbackReason = 'aborted';
        } else {
          fallbackReason = outcome.status;
        }
        break;
      }

      let acceptedInChunk = 0;
      if (outcome.parsed) {
        for (const [k, v] of Object.entries(outcome.parsed.labels)) {
          if (v) {
            llmResults[k] = v;
            cjkRejectedKeys.delete(k);
            acceptedInChunk += 1;
          }
        }
        for (const [mk, mv] of Object.entries(outcome.parsed.moods)) {
          if (mv && !llmMoodCandidates[mk as BuiltInMoodKey]) {
            llmMoodCandidates[mk as BuiltInMoodKey] = mv;
          }
        }
      }
      for (const rk of outcome.rejectedCjkKeys) {
        if (!llmResults[rk]) {
          cjkRejectedKeys.add(rk);
        }
      }

      if (acceptedInChunk > 0) {
        usedLlm = true;
        completedChunks += 1;
      }
      if (acceptedInChunk < chunk.length) {
        fallbackReason = fallbackReason ?? 'parse_error';
      }
    }

    // Pass 2: Single reinforcement retry pass for missing or CJK-rejected items
    const missingAfterPass1 = translatableForLlm.filter((item) => !llmResults[item.key]);
    const canRunReinforcePass =
      missingAfterPass1.length > 0 &&
      !aborted &&
      !params.signal?.aborted &&
      fallbackReason !== 'unavailable' &&
      fallbackReason !== 'timeout';

    if (canRunReinforcePass) {
      const reinforceChunkSize = Math.min(DEFAULT_GIMMICK_LLM_REINFORCE_CHUNK_SIZE, chunkSize);
      const reinforceTotalChunks = Math.ceil(missingAfterPass1.length / reinforceChunkSize);

      for (let rIdx = 0; rIdx < reinforceTotalChunks; rIdx += 1) {
        if (params.signal?.aborted) {
          aborted = true;
          fallbackReason = 'aborted';
          break;
        }

        const rChunk = missingAfterPass1.slice(
          rIdx * reinforceChunkSize,
          (rIdx + 1) * reinforceChunkSize
        );
        params.onProgress?.({
          currentChunk: rIdx + 1,
          totalChunks: reinforceTotalChunks,
          message: `미번역 기믹 보강 번역 중 ${rIdx + 1}/${reinforceTotalChunks}`,
        });

        const outcome = await executeChunkWithSchemaFallback(
          rChunk,
          subsequentChunkTimeoutMs,
          true
        );
        if (outcome.status !== 'ok') {
          if (outcome.status === 'aborted') {
            aborted = true;
            fallbackReason = 'aborted';
          } else {
            fallbackReason = outcome.status;
          }
          break;
        }

        if (outcome.parsed) {
          for (const [k, v] of Object.entries(outcome.parsed.labels)) {
            if (v) {
              llmResults[k] = v;
              cjkRejectedKeys.delete(k);
              usedLlm = true;
            }
          }
          for (const [mk, mv] of Object.entries(outcome.parsed.moods)) {
            if (mv && !llmMoodCandidates[mk as BuiltInMoodKey]) {
              llmMoodCandidates[mk as BuiltInMoodKey] = mv;
            }
          }
        }
        for (const rk of outcome.rejectedCjkKeys) {
          if (!llmResults[rk]) {
            cjkRejectedKeys.add(rk);
          }
        }
      }
    }
  }

  let translatedCount = 0;
  let remainingUntranslatedCount = 0;

  for (const item of sourceItems) {
    const rawLlm = llmResults[item.key]?.trim();
    const validLlm = rawLlm ? validateLlmTranslatedLabel(rawLlm, item.rawText) : null;
    if (validLlm) {
      nextLabels[item.key] = validLlm;
      if (item.expressionName) {
        nextLabels[`expr:${item.expressionName}`] = validLlm;
      }
      llmTranslatedCount += 1;
      translatedCount += 1;
      continue;
    }

    // Preserve already-confirmed Korean existing labels without overwriting via offline dict
    if (item.resolvedExistingKorean && item.existingCandidate) {
      const kept = item.existingCandidate.trim();
      nextLabels[item.key] = kept;
      if (item.expressionName) {
        nextLabels[`expr:${item.expressionName}`] = kept;
      }
      continue;
    }

    const fromOffline = item.offlineTranslation;
    const offlineHasCjk = UNTRANSLATED_CJK_KANA_RE.test(fromOffline);
    const unchangedByOffline =
      !fromOffline ||
      offlineHasCjk ||
      fromOffline.toLowerCase() === item.rawText.trim().toLowerCase();

    // Protect existing meaningful non-CJK display labels from being overwritten by untranslated fallback codes
    if (
      unchangedByOffline &&
      isMeaningfulExistingLabel(item.existingCandidate, item.rawText, item.originalCode)
    ) {
      const kept = item.existingCandidate.trim();
      nextLabels[item.key] = kept;
      if (item.expressionName) {
        nextLabels[`expr:${item.expressionName}`] = kept;
      }
      continue;
    }

    if (fromOffline) {
      nextLabels[item.key] = fromOffline;
      if (item.expressionName) {
        nextLabels[`expr:${item.expressionName}`] = fromOffline;
      }

      if (offlineHasCjk) {
        // Unregistered CJK/kana remained intact: never count as translated
        remainingUntranslatedCount += 1;
      } else {
        offlineFallbackCount += 1;
        if (item.completeOfflineKorean || (fromOffline !== item.rawText && HANGUL_RE.test(fromOffline))) {
          translatedCount += 1;
        } else if (translatableKeySet.has(item.key) && !HANGUL_RE.test(fromOffline)) {
          remainingUntranslatedCount += 1;
        }
      }
    } else if (translatableKeySet.has(item.key)) {
      remainingUntranslatedCount += 1;
    }
  }

  // Merge any validated mood suggestions with existing bindings, then infer all 6 dialogue moods across full Korean corpus
  const seededBindings: Record<string, Live2dMoodBinding> = {
    ...params.existingBindings,
  };
  const keyToExpressionName = new Map<string, string>();
  for (const item of sourceItems) {
    if (item.expressionName) {
      keyToExpressionName.set(item.key, item.expressionName);
      keyToExpressionName.set(item.expressionName, item.expressionName);
      keyToExpressionName.set(item.expressionName.toLowerCase(), item.expressionName);
    }
  }
  for (const [moodKey, candidateRef] of Object.entries(llmMoodCandidates)) {
    if (!candidateRef) continue;
    const existingValid =
      seededBindings[moodKey]?.expressionName &&
      params.expressions.some((e) => e.name === seededBindings[moodKey]?.expressionName);
    if (existingValid) continue;
    const resolvedExpr =
      keyToExpressionName.get(candidateRef) ??
      keyToExpressionName.get(candidateRef.toLowerCase());
    if (resolvedExpr && params.expressions.some((e) => e.name === resolvedExpr)) {
      seededBindings[moodKey] = {
        ...seededBindings[moodKey],
        expressionName: resolvedExpr,
      };
    }
  }

  const moodBindings = inferLive2dMoodBindingsFromLabels({
    expressions: params.expressions,
    motionGroups: params.motionGroups,
    quickActions: params.quickActions,
    displayLabels: nextLabels,
    keyTxtEntries: params.keyTxtEntries,
    existingBindings: seededBindings,
    overwriteExisting: false,
  });

  const cjkRejectedCount = cjkRejectedKeys.size;

  if (
    usedLlm &&
    remainingUntranslatedCount === 0 &&
    cjkRejectedCount === 0 &&
    !aborted &&
    fallbackReason !== 'timeout' &&
    fallbackReason !== 'unavailable'
  ) {
    if (fallbackReason === 'parse_error') {
      fallbackReason = undefined;
    }
    completedChunks = totalChunks;
  }

  return {
    displayLabels: nextLabels,
    moodBindings,
    translatedCount,
    usedLlm,
    llmTranslatedCount,
    offlineFallbackCount,
    skippedResolvedCount,
    cjkRejectedCount,
    remainingUntranslatedCount,
    completedChunks,
    totalChunks,
    ...(aborted ? { aborted: true } : {}),
    ...(fallbackReason ? { fallbackReason } : {}),
  };
}
