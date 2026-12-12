# -*- coding: utf-8 -*-
import html
import os
import shutil
import subprocess
import time
from pathlib import Path

import fitz  # PyMuPDF

ROOT = Path(r"D:\文档\英语听力")
OUT = ROOT / "三年级上册听力_成品"
BUILD = ROOT / "build" / "pdf_build"
BUILD.mkdir(parents=True, exist_ok=True)
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

PAPERS = {}


def mc(n, q, opts, ans, exp):
    return {"n": n, "q": q, "opts": opts, "ans": ans, "exp": exp}


# ---------------- A 卷 ----------------
A_parts = [
    {
        "title": "一、听单词，选一选",
        "score": "5小题，每小题5分，共25分",
        "instr": "听下面五个句子，从每小题所给的三个选项中选出你听到的单词。每个句子读两遍。",
        "kind": "mc",
        "items": [
            mc(1, "Which word do you hear?", ["bird", "rabbit", "panda"], "A", "录音原文为“Look at the bird in the tree.”，听到的是 bird。"),
            mc(2, "Which word do you hear?", ["lion", "tiger", "duck"], "B", "录音原文为“The tiger is strong and big.”，听到的是 tiger。"),
            mc(3, "Which word do you hear?", ["lunch", "dinner", "breakfast"], "C", "录音原文为“I have some eggs for breakfast.”，听到的是 breakfast。"),
            mc(4, "Which word do you hear?", ["library", "playground", "hall"], "B", "录音原文为“The playground is next to the gym.”，听到的是 playground。"),
            mc(5, "Which word do you hear?", ["Sunday", "Monday", "Tuesday"], "B", "录音原文为“We have a music lesson on Monday.”，听到的是 Monday。"),
        ],
    },
    {
        "title": "二、听对话，排顺序",
        "score": "4小题，每小题5分，共20分",
        "instr": "听下面一段对话，按动物在对话中出现的先后顺序，在方框内填写 1—4。对话读两遍。",
        "kind": "sort",
        "items": [
            {"n": 6, "word": "bird", "ans": "3", "exp": "对话顺序为 rabbit → tiger → bird → lion，bird 排第 3。"},
            {"n": 7, "word": "lion", "ans": "4", "exp": "lion 在对话最后出现，排第 4。"},
            {"n": 8, "word": "rabbit", "ans": "1", "exp": "rabbit 在对话开头出现，排第 1。"},
            {"n": 9, "word": "tiger", "ans": "2", "exp": "tiger 在 rabbit 之后出现，排第 2。"},
        ],
    },
    {
        "title": "三、听短文，判一判",
        "score": "5小题，每小题5分，共25分",
        "instr": "听下面一段短文，判断下列句子是否符合短文内容。相符的写 T，不相符的写 F。短文读两遍。",
        "kind": "tf",
        "items": [
            {"n": 10, "q": "Tom goes to the zoo on Sunday.", "ans": "T", "exp": "原文说“Today is Sunday. Tom and his sister go to the zoo.”，相符。"},
            {"n": 11, "q": "Tom is old and weak.", "ans": "F", "exp": "原文说“Tom is young, but he is strong.”，不是又老又虚弱。"},
            {"n": 12, "q": "Tom can swim and climb.", "ans": "T", "exp": "原文说“He can swim and climb.”，相符。"},
            {"n": 13, "q": "The panda can climb.", "ans": "T", "exp": "原文说 panda“It can climb, too.”，相符。"},
            {"n": 14, "q": "Tom's sister wants some ice cream.", "ans": "F", "exp": "妹妹想要 cake and milk；想要 ice cream 的是 Tom。"},
        ],
    },
    {
        "title": "四、听句子，选中文",
        "score": "4小题，每小题5分，共20分",
        "instr": "听下面四个句子，从每小题所给的三个选项中选出与句子意思相符的中文。每个句子读两遍。",
        "kind": "mc",
        "items": [
            mc(15, "Choose the correct Chinese meaning.", ["我会踢足球。", "我会跳绳。", "我会骑自行车。"], "B", "jump rope 意为“跳绳”。"),
            mc(16, "Choose the correct Chinese meaning.", ["图书馆在教师办公室旁边。", "图书馆在体育馆旁边。", "图书馆在操场旁边。"], "A", "next to 意为“在……旁边”，teachers' office 是教师办公室。"),
            mc(17, "Choose the correct Chinese meaning.", ["不要在走廊里跑。", "不要在图书馆吃东西。", "不要在教室里睡觉。"], "B", "Don't eat in the library. 意为“不要在图书馆吃东西”。"),
            mc(18, "Choose the correct Chinese meaning.", ["我想要一些牛奶。", "我想要一些水果。", "我想要一些蛋糕。"], "B", "fruit 意为“水果”。"),
        ],
    },
    {
        "title": "五、长对话理解",
        "score": "2小题，每小题5分，共10分",
        "instr": "听下面一段较长对话，回答第19、20小题。对话读两遍。",
        "kind": "mc",
        "items": [
            mc(19, "What does Lily want to eat?", ["Salad and fruit.", "Pizza and milk.", "Cake and ice cream."], "A", "Lily 说“I want some salad and fruit.”。"),
            mc(20, "Where are they?", ["In the library.", "In the lunchroom.", "In the gym."], "B", "对话说“In the lunchroom.”，lunchroom 是食堂。"),
        ],
    },
]

# ---------------- B 卷 ----------------
B_parts = [
    {
        "title": "一、听句子，选答语",
        "score": "5小题，每小题5分，共25分",
        "instr": "听下面五个句子，从每小题所给的三个选项中选出最恰当的英语答语。每个句子读两遍。",
        "kind": "mc",
        "items": [
            mc(1, "Choose the best response.", ["Good morning, Tom.", "Good night, Tom.", "Goodbye, Tom."], "A", "“Good morning”的答语是“Good morning”。"),
            mc(2, "Choose the best response.", ["I want some dinner.", "I want some eggs.", "I want some Monday."], "B", "问 breakfast 想吃什么，答“I want some eggs.”最恰当。"),
            mc(3, "Choose the best response.", ["Yes, I do.", "Yes, I am.", "Yes, I can."], "C", "“Can you ...?”用“Yes, I can.”回答。"),
            mc(4, "Choose the best response.", ["It's nice.", "It's next to the music room.", "It's five o'clock."], "B", "问 art room 在哪里，答“It's next to the music room.”。"),
            mc(5, "Choose the best response.", ["He is a policeman.", "He is fine.", "He is at home."], "A", "问父亲职业，答“He is a policeman.”；B 回答身体状况，C 回答地点。"),
        ],
    },
    {
        "title": "二、听短文，回答问题",
        "score": "5小题，每小题5分，共25分",
        "instr": "听下面一段短文，回答第6—10小题。短文读两遍。",
        "kind": "mc",
        "items": [
            mc(6, "What does Tom do on Thursday?", ["He reads books.", "He rides a bike.", "He draws pictures."], "B", "原文说“On Thursday, he rides a bike.”。"),
            mc(7, "What can we learn about Tom?", ["He is busy.", "He is lazy.", "He is weak."], "A", "Tom 从周一到周日都有安排，说明他很忙。"),
            mc(8, "Who is a farmer?", ["Tom.", "Tom's father.", "Tom's grandfather."], "B", "原文说“His father is a farmer.”。"),
            mc(9, "What does Tom do on Saturday?", ["He helps on the farm.", "He plays football.", "He goes to see his grandfather."], "A", "原文说“On Saturday, he helps his father on the farm.”。"),
            mc(10, "Why is Tom happy?", ["Because he has a busy but nice week.", "Because he doesn't go to school.", "Because he is tired."], "A", "Tom 一周忙碌而充实，原文说“Tom is tired, but he is happy.”。"),
        ],
    },
    {
        "title": "三、短对话理解",
        "score": "4小题，每小题5分，共20分",
        "instr": "听下面两段对话，每段对话后有两个小题。每段对话读两遍。",
        "kind": "mc",
        "subheads": {11: "第一段对话", 13: "第二段对话"},
        "items": [
            mc(11, "What does Tom want?", ["An apple.", "Some cake.", "Some milk."], "B", "Tom 说“Can I have some cake?”，他想要蛋糕。"),
            mc(12, "Why does Mum say no?", ["Because dinner is soon.", "Because Tom is full.", "Because she has no cake."], "A", "妈妈说“Dinner is at 6:00.”，现在 4:30，晚饭快到了。"),
            mc(13, "Where is the art room?", ["Next to the gym.", "Next to the library.", "Next to the music room."], "A", "对话说“The art room is on the second floor, next to the gym.”。"),
            mc(14, "Which room is on the second floor?", ["The art room.", "The library.", "The music room."], "A", "art room 在 second floor；music room 和 library 都在 first floor。"),
        ],
    },
    {
        "title": "四、长对话理解",
        "score": "4小题，每小题5分，共20分",
        "instr": "听下面一段较长对话，回答第15—18小题。对话读两遍。",
        "kind": "mc",
        "items": [
            mc(15, "What does Peter want to do tomorrow?", ["Read a book.", "Ride a bike.", "Draw a picture."], "B", "Peter 说“I want to ride a bike in the park.”。"),
            mc(16, "Why can't the girl go with Peter in the morning?", ["She has an art lesson.", "She has a music lesson.", "She must clean the room."], "B", "女孩说“I have a music lesson in the morning.”。"),
            mc(17, "What may the weather be like in the afternoon?", ["Sunny.", "Snowy.", "Rainy."], "C", "女孩说“But it may rain.”，对应 rainy。"),
            mc(18, "Why do they choose the library?", ["Because it is near the park.", "Because it is quiet.", "Because it is big."], "A", "Peter 说“It's near the park.”，这是选图书馆的原因。"),
        ],
    },
    {
        "title": "五、听短文，补全概要",
        "score": "2小题，每小题5分，共10分",
        "instr": "听下面一段短文，根据短文内容补全概要。每空一词，从方框中选择。短文读两遍。",
        "kind": "summary",
        "summary": "Mrs Brown is a {19}. She is busy every day. She gets up {20}. On Sunday, she goes to the library with her son.",
        "bank": ["driver", "farmer", "early", "late"],
        "items": [
            {"n": 19, "ans": "A", "exp": "原文说“Mrs Brown is a driver.”，选 A. driver。"},
            {"n": 20, "ans": "C", "exp": "原文说“She gets up early ...”，选 C. early。"},
        ],
    },
]

# ---------------- C 卷 ----------------
C_parts = [
    {
        "title": "一、短对话理解",
        "score": "6小题，每小题5分，共30分",
        "instr": "听下面六段短对话，每段对话后有一个小题。每段对话读两遍。",
        "kind": "mc",
        "items": [
            mc(1, "Why can't the boy have ice cream?", ["Because he is full.", "Because lunch is near.", "Because it is cold."], "B", "现在 11:30，12:00 吃午饭，所以不能吃冰激凌，因为午饭快到了。"),
            mc(2, "When does the library open on Sunday?", ["At nine o'clock.", "At nine thirty.", "At ten o'clock."], "B", "对话说“it opens at 9:30, not 9:00.”。"),
            mc(3, "What does the girl's father do?", ["An actor.", "A policeman.", "A waiter."], "A", "对话说“he is an actor.”。"),
            mc(4, "What will the girl do after school?", ["Play football.", "See a dentist.", "Go to the library."], "B", "女孩说“I have to see the dentist at 4:30.”。"),
            mc(5, "Where are they?", ["In the gym.", "In the lunchroom.", "In the library."], "C", "“Don't shout in the library.”和“books about animals”表明他们在图书馆。"),
            mc(6, "Why is Tom late?", ["He got up late.", "He waited at the light.", "He missed the bus."], "B", "Tom 说“The traffic light was red, and I waited.”。"),
        ],
    },
    {
        "title": "二、长对话理解",
        "score": "6小题，每小题5分，共30分",
        "instr": "听下面一段较长对话，回答第7—12小题。对话读两遍。",
        "kind": "mc",
        "items": [
            mc(7, "What is Jack doing?", ["Making a plan.", "Feeding ducks.", "Riding a bike."], "A", "Jack 说“I'm making a plan for our class visit ...”。"),
            mc(8, "Where will the class go?", ["To a zoo.", "To a farm.", "To a park."], "B", "对话说“our class visit to the farm”。"),
            mc(9, "What can we learn about the farm?", ["It has ducks and other animals.", "It is far from the school.", "It is open only on Saturday."], "A", "对话提到 feed the ducks, see the animals，说明农场有鸭子和其他动物。"),
            mc(10, "What must they NOT do near the animals?", ["Eat or drink.", "Shout or run.", "Sing or dance."], "B", "Jack 说“Don't shout or run near the animals.”。"),
            mc(11, "When does the bus leave?", ["At eight thirty.", "At eight forty-five.", "At nine o'clock."], "B", "对话说“The bus leaves at 8:45.”，即 eight forty-five。"),
            mc(12, "Why do they meet at 8:30?", ["Because the bus leaves at 8:45.", "Because the farm is near.", "Because lunch is at 8:30."], "A", "8:30 集合是为了赶 8:45 的校车。"),
        ],
    },
    {
        "title": "三、文章理解",
        "score": "8小题，每小题5分，共40分",
        "instr": "听下面一段短文，回答第13—20小题。短文读两遍。",
        "kind": "mc",
        "items": [
            mc(13, "What is the passage mainly about?", ["A busy and kind policewoman.", "A day at the gym.", "A girl's school life."], "A", "全文介绍一位忙碌又友善的女警察 Mrs Wang。"),
            mc(14, "What is Mrs Wang's job?", ["A driver.", "A policewoman.", "A dentist."], "B", "原文说“Mrs Wang is a policewoman.”。"),
            mc(15, "Where does Mrs Wang work?", ["On a busy street.", "In a library.", "On a farm."], "A", "原文说“She works on a busy street.”。"),
            mc(16, "What does Mrs Wang do at the red light?", ["She tells drivers to stop.", "She drives a bus.", "She runs across the street."], "A", "原文说“She also tells drivers to stop at the red light.”。"),
            mc(17, "What does she say to people who are late?", ['"Please run."', '"Please wait."', '"Please go home."'], "B", "对迟到想跑的人，她说“Please wait. It is a rule.”。"),
            mc(18, "What can we learn about Mrs Wang?", ["She is lazy and weak.", "She is kind but busy.", "She is old and strict."], "B", "原文说“She is kind but busy.”。"),
            mc(19, "What does Mrs Wang do after work?", ["She goes to the gym.", "She goes to the library.", "She goes to the lunchroom."], "A", "原文说“After work, she goes to the gym.”。"),
            mc(20, "Why does Mrs Wang go to see her parents on Sunday?", ["To help them.", "To ask for money.", "To clean her own house."], "A", "她去看父母，帮他们打扫房子、做晚饭。"),
        ],
    },
]

PAPERS = {
    "A": {
        "title": "外研版三年级上册英语听力测试 A卷",
        "subtitle": "基础卷",
        "time": "约15分钟",
        "scope": "外研版三年级上册 Unit 1—Unit 8 核心词汇与句型；以单词辨识、句子理解为主。",
        "parts": A_parts,
    },
    "B": {
        "title": "外研版三年级上册英语听力测试 B卷",
        "subtitle": "提升卷",
        "time": "约15分钟",
        "scope": "在 A 卷基础上增加英语应答、语篇理解和简单推断，答案不能全部直接从原文中听到。",
        "parts": B_parts,
    },
    "C": {
        "title": "外研版三年级上册英语听力测试 C卷",
        "subtitle": "挑战卷",
        "time": "约18分钟",
        "scope": "侧重综合理解与推断，材料信息密度高于 A、B 卷，部分题目需要理解后作答。",
        "parts": C_parts,
    },
}

BASE_CSS = r"""
@page { size: A4; margin: 13mm 14mm 15mm 14mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "Microsoft YaHei", "Microsoft YaHei UI", "SimSun", sans-serif;
  font-size: 10.2pt;
  line-height: 1.5;
  color: #1b1b1b;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.en { font-family: "Segoe UI", "Microsoft YaHei", sans-serif; }
.exam-header { border-bottom: 2.2pt solid #1f4e79; padding-bottom: 5px; margin-bottom: 7px; }
.exam-header .eyebrow { font-size: 8.3pt; color: #1f4e79; letter-spacing: 1.5px; font-weight: 700; }
.exam-header h1 { font-size: 17.5pt; line-height: 1.2; margin: 2px 0 4px; color: #12324f; letter-spacing: .5px; }
.exam-header .sub { font-size: 10pt; color: #555; font-weight: 400; margin-left: 6px; }
.meta-line { display: flex; justify-content: space-between; font-size: 8.8pt; color: #444; margin-top: 3px; }
.fill-line { margin-top: 6px; font-size: 9.2pt; color: #333; display: flex; gap: 14px; }
.fill-line span { flex: 1; }
.fill-line b { font-weight: 400; }
.u { display: inline-block; min-width: 58px; border-bottom: 1px solid #444; height: 14px; }
.notice {
  background: #f3f7fb; border-left: 3px solid #1f4e79;
  padding: 5px 8px; font-size: 8.8pt; color: #333; margin: 6px 0 8px;
}
.scope { font-size: 8.6pt; color: #555; margin: 0 0 8px; }
.part { margin-top: 8px; }
.part-title {
  display: flex; justify-content: space-between; align-items: baseline;
  border-bottom: 1px solid #c7d5e4; padding-bottom: 2px; margin-bottom: 4px;
  break-after: avoid;
}
.part-title h2 { font-size: 11.3pt; margin: 0; color: #1f4e79; }
.part-title .score { font-size: 8.4pt; color: #666; white-space: nowrap; }
.instruction { font-size: 8.9pt; color: #4d4d4d; margin: 0 0 5px; }
.subhead { font-size: 9.2pt; color: #1f4e79; font-weight: 700; margin: 6px 0 3px; }
.q { margin: 0 0 5.5px; break-inside: avoid; }
.q-line { display: flex; gap: 3px; }
.q-no { flex: 0 0 22px; font-weight: 700; color: #1f4e79; }
.q-text { flex: 1; }
.opts {
  display: grid; grid-template-columns: repeat(3, 1fr);
  gap: 1px 9px; margin: 2px 0 0 25px; font-size: 9.7pt; line-height: 1.35;
}
.opt b { color: #1f4e79; }
.sort-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; margin: 7px 0 4px 25px; }
.sort-item {
  border: 1px solid #cfdae6; border-radius: 4px; padding: 6px 8px;
  display: flex; justify-content: space-between; align-items: center; gap: 6px;
  font-size: 10pt;
}
.sort-item .num { color: #1f4e79; font-weight: 700; }
.sort-item .box { width: 28px; height: 23px; border: 1.2px solid #1f4e79; border-radius: 3px; flex: 0 0 28px; }
.tf { display: flex; gap: 8px; align-items: flex-end; margin: 0 0 5px 25px; break-inside: avoid; }
.tf-text { flex: 1; }
.tf-text b { color: #1f4e79; margin-right: 3px; }
.tf-box { flex: 0 0 64px; border-bottom: 1px solid #333; height: 17px; }
.summary {
  border: 1px solid #cfdae6; background: #fbfcfe; border-radius: 4px;
  padding: 9px 12px; margin: 6px 0 0 25px; line-height: 2.0; font-size: 10.2pt;
}
.blank {
  display: inline-block; min-width: 58px; border-bottom: 1.2px solid #1f4e79;
  text-align: center; font-weight: 700; color: #1f4e79; line-height: 1.2;
}
.wordbank {
  border: 1px dashed #1f4e79; background: #f7fafd; border-radius: 4px;
  padding: 5px 10px; margin: 7px 0 0 25px; font-size: 9.6pt;
}
.wordbank b { color: #1f4e79; }
.answer-grid { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; margin-top: 4px; }
.ans-cell { border: 1px solid #cfdae6; border-radius: 3px; text-align: center; padding: 4px 1px 3px; background: #fbfcfe; }
.ans-cell .num { font-size: 7.8pt; color: #666; line-height: 1.1; }
.ans-cell .ans { font-size: 12pt; font-weight: 700; color: #1f4e79; line-height: 1.2; }
.exp-table { width: 100%; border-collapse: collapse; font-size: 9.1pt; }
.exp-table th { background: #eaf1f8; color: #12324f; border-bottom: 1px solid #b9cadb; padding: 4px 5px; text-align: left; }
.exp-table td { border-bottom: 1px solid #dde6ef; padding: 3.5px 5px; vertical-align: top; }
.exp-table td.no { width: 7%; text-align: center; font-weight: 700; color: #1f4e79; }
.exp-table td.ans { width: 8%; text-align: center; font-weight: 700; }
.exp-table tr { break-inside: avoid; }
.rubric { margin-top: 8px; border: 1px solid #cfdae6; background: #f8fafc; border-radius: 4px; padding: 7px 10px; font-size: 9.1pt; }
.rubric h3 { font-size: 10.2pt; color: #1f4e79; margin: 0 0 4px; }
.rubric ul { margin: 0; padding-left: 18px; }
.rubric li { margin: 1px 0; }
.note { font-size: 8.4pt; color: #666; margin-top: 6px; }
"""

A_EXTRA_CSS = r"""
@page { size: A4; margin: 10.5mm 13mm 12mm 13mm; }
body { font-size: 9.85pt; line-height: 1.44; }
.exam-header { padding-bottom: 4px; margin-bottom: 5px; }
.exam-header .eyebrow { font-size: 8pt; }
.exam-header h1 { font-size: 16.6pt; margin: 1px 0 3px; }
.meta-line { font-size: 8.5pt; }
.fill-line { margin-top: 4px; font-size: 8.9pt; }
.notice { padding: 4px 7px; margin: 4px 0 6px; font-size: 8.5pt; }
.scope { margin-bottom: 5px; font-size: 8.3pt; }
.part { margin-top: 5px; }
.part-title { padding-bottom: 1px; margin-bottom: 3px; }
.part-title h2 { font-size: 10.9pt; }
.part-title .score { font-size: 8.1pt; }
.instruction { font-size: 8.6pt; margin-bottom: 3px; }
.q { margin-bottom: 3.8px; }
.q-no { flex: 0 0 21px; }
.opts { font-size: 9.35pt; line-height: 1.28; gap: 0 8px; margin-top: 1px; }
.sort-grid { margin: 4px 0 2px 24px; gap: 6px; }
.sort-item { padding: 4px 7px; }
.tf { margin-bottom: 3.5px; }
.summary { padding: 7px 10px; }
"""


def esc(s):
    return html.escape(str(s), quote=False)


def render_mc(part):
    out = []
    subs = part.get("subheads", {})
    for it in part["items"]:
        if it["n"] in subs:
            out.append(f'<div class="subhead">{esc(subs[it["n"]])}</div>')
        opts = "".join(
            f'<div class="opt"><b>{chr(65+i)}.</b> {esc(o)}</div>'
            for i, o in enumerate(it["opts"])
        )
        out.append(
            f'<div class="q"><div class="q-line"><span class="q-no">{it["n"]}.</span>'
            f'<span class="q-text en">{esc(it["q"])}</span></div>'
            f'<div class="opts">{opts}</div></div>'
        )
    return "".join(out)


def render_parts(paper_key):
    p = PAPERS[paper_key]
    out = []
    for part in p["parts"]:
        out.append(
            f'<section class="part"><div class="part-title"><h2>{esc(part["title"])}</h2>'
            f'<span class="score">{esc(part["score"])}</span></div>'
            f'<div class="instruction">{esc(part["instr"])}</div>'
        )
        k = part["kind"]
        if k == "mc":
            out.append(render_mc(part))
        elif k == "sort":
            items = "".join(
                f'<div class="sort-item"><span><span class="num">{it["n"]}.</span> {esc(it["word"])}</span><span class="box"></span></div>'
                for it in part["items"]
            )
            out.append(f'<div class="sort-grid">{items}</div>')
        elif k == "tf":
            items = "".join(
                f'<div class="tf"><span class="tf-text"><b>{it["n"]}.</b> <span class="en">{esc(it["q"])}</span></span><span class="tf-box"></span></div>'
                for it in part["items"]
            )
            out.append(items)
        elif k == "summary":
            s = esc(part["summary"])
            s = s.replace("{19}", '<span class="blank">19</span>').replace("{20}", '<span class="blank">20</span>')
            bank = " &nbsp;&nbsp; ".join(
                f'<b>{chr(65+i)}.</b> {esc(w)}' for i, w in enumerate(part["bank"])
            )
            out.append(
                f'<div class="summary en">{s}</div>'
                f'<div class="wordbank"><b>Word bank:</b> &nbsp; {bank}</div>'
            )
        out.append("</section>")
    return "".join(out)


def question_html(paper_key):
    p = PAPERS[paper_key]
    parts_html = render_parts(paper_key)
    extra = A_EXTRA_CSS if paper_key == "A" else ""
    body_class = "compact" if paper_key == "A" else ""
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>{esc(p['title'])} {esc(p['subtitle'])}</title>
<style>{BASE_CSS}{extra}</style></head>
<body class="{body_class}">
<header class="exam-header">
  <div class="eyebrow">小学英语 · 听力测试</div>
  <h1>{esc(p['title'])}<span class="sub">（{esc(p['subtitle'])}）</span></h1>
  <div class="meta-line"><span>时间：{esc(p['time'])}</span><span>满分：100分</span><span>共20小题</span></div>
</header>
<div class="fill-line"><span><b>姓名：</b><span class="u"></span></span><span><b>班级：</b><span class="u"></span></span><span><b>得分：</b><span class="u"></span></span></div>
<div class="notice">答题提示：听力材料均读两遍。选择题在 A、B、C 三个选项中选出最佳答案；判断题写 T 或 F；排序题在方框内填写 1—4；概要补全从 Word bank 中选择。请将答案写在题号后的指定位置。</div>
<div class="scope">命题范围：{esc(p['scope'])}</div>
{parts_html}
</body></html>"""


def answer_html(paper_key):
    p = PAPERS[paper_key]
    items = []
    for part in p["parts"]:
        items.extend(part["items"])
    items.sort(key=lambda x: x["n"])
    grid = "".join(
        f'<div class="ans-cell"><div class="num">{it["n"]}</div><div class="ans">{esc(it["ans"])}</div></div>'
        for it in items
    )
    rows = "".join(
        f'<tr><td class="no">{it["n"]}</td><td class="ans">{esc(it["ans"])}</td><td>{esc(it["exp"])}</td></tr>'
        for it in items
    )
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>{esc(p['title'])} {esc(p['subtitle'])} 答案</title>
<style>{BASE_CSS}
.answer-head {{ border-bottom: 2.2pt solid #1f4e79; padding-bottom: 5px; margin-bottom: 8px; }}
.answer-head h1 {{ font-size: 17pt; margin: 0 0 2px; color: #12324f; }}
.answer-head .sub {{ font-size: 9.2pt; color: #555; }}
</style></head>
<body>
<header class="answer-head">
  <h1>{esc(p['title'])}<span class="sub">（{esc(p['subtitle'])}）</span></h1>
  <div class="sub">参考答案与评分说明 · 共20小题 · 每小题5分 · 满分100分</div>
</header>
<div class="notice">答案速查：下表按题号排列。排序题答案填写 1—4；判断题答案写 T 或 F；概要补全答案写字母。</div>
<div class="answer-grid">{grid}</div>
<h2 style="font-size:12pt;color:#1f4e79;margin:14px 0 4px;">逐题简析</h2>
<table class="exp-table"><thead><tr><th>题号</th><th>答案</th><th>简析</th></tr></thead><tbody>{rows}</tbody></table>
<div class="rubric">
  <h3>评分标准与使用建议</h3>
  <ul>
    <li>每小题 5 分，共 20 小题，满分 100 分；答案唯一，不倒扣分。</li>
    <li>排序题必须按 1—4 的顺序填写，顺序错误或数字重复不得分。</li>
    <li>判断题写 T 或 F；写成 true / false 且意思正确，可同等给分。</li>
    <li>概要补全写字母；多选、错选或拼写模糊无法辨认的，不得分。</li>
    <li>建议等级：90—100 优秀；80—89 良好；70—79 合格；60—69 待提高；60 分以下需巩固。</li>
    <li>A、B、C 三卷可独立使用，也可按 A→B→C 的顺序进阶训练。</li>
  </ul>
</div>
<div class="note">说明：本答案只提供答案与简析，听力原文见同目录“讲稿”文件夹中的对应 txt 文件。</div>
</body></html>"""


def edge_print(html_path, pdf_path, tag):
    if pdf_path.exists():
        pdf_path.unlink()
    profile = BUILD / f"edge-profile-{tag}"
    if profile.exists():
        shutil.rmtree(profile, ignore_errors=True)
    profile.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(EDGE),
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--no-pdf-header-footer",
        "--run-all-compositor-stages-before-draw",
        "--virtual-time-budget=1500",
        f"--user-data-dir={profile}",
        f"--print-to-pdf={pdf_path}",
        html_path.as_uri(),
    ]
    try:
        subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90)
    except Exception as e:
        print("edge error", tag, e)
    for _ in range(120):
        if pdf_path.exists() and pdf_path.stat().st_size > 2000:
            s1 = pdf_path.stat().st_size
            time.sleep(0.2)
            s2 = pdf_path.stat().st_size
            if s1 == s2:
                break
        time.sleep(0.2)
    if not pdf_path.exists():
        raise RuntimeError(f"PDF not generated: {pdf_path}")


def stamp_footer(pdf_path):
    doc = fitz.open(pdf_path)
    n = doc.page_count
    for i, page in enumerate(doc):
        w, h = page.rect.width, page.rect.height
        page.draw_line((40, h - 27), (w - 40, h - 27), color=(0.72, 0.78, 0.84), width=0.5)
        text = f"第 {i+1} 页 / 共 {n} 页"
        rect = fitz.Rect(0, h - 26, w, h - 10)
        page.insert_textbox(rect, text, fontsize=8, fontname="china-s",
                            color=(0.42, 0.45, 0.48), align=1)
    tmp = pdf_path.with_suffix(".stamped.pdf")
    doc.save(tmp, garbage=3, deflate=True)
    doc.close()
    tmp.replace(pdf_path)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for key in ["A", "B", "C"]:
        qhtml = question_html(key)
        ahtml = answer_html(key)
        qh = BUILD / f"{key}_question.html"
        ah = BUILD / f"{key}_answer.html"
        qh.write_text(qhtml, encoding="utf-8")
        ah.write_text(ahtml, encoding="utf-8")
        qpdf = OUT / f"{key}卷_题目.pdf"
        apdf = OUT / f"{key}卷_答案.pdf"
        edge_print(qh, qpdf, f"{key}q")
        edge_print(ah, apdf, f"{key}a")
        stamp_footer(qpdf)
        stamp_footer(apdf)
        print(key, "question", qpdf.stat().st_size, "answer", apdf.stat().st_size)


if __name__ == "__main__":
    main()
