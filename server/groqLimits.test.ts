import assert from 'node:assert/strict';
import test from 'node:test';
import { lessonWait, rateLimit } from './groqLimits';
import { generateCategoryMatrixBatch } from './aiPdfEngine';

test('reads Groq wait times and distinguishes daily and oversized requests', () => {
  assert.equal(rateLimit(new Headers(), 'Please try again in 1m2.4s.').seconds, 63);
  assert.equal(rateLimit(new Headers({'x-ratelimit-reset-tokens':'12.3s'}), 'TPM').seconds, 13);
  assert.equal(rateLimit(new Headers(), 'tokens per day').seconds, 0);
  assert.ok(rateLimit(new Headers(), 'Request too large for model').oversized);
});

test('three categories for two teams survive a temporary Groq limit without losing verification', async t => {
  const old = process.env;
  process.env = {...old, GROQ_API_KEY:'mock'};
  t.after(() => { process.env = old; });
  const pages = [1,2,3].map(num => ({num, text: 'The research team recorded sample number ' + num}));
  let generated = 0;
  let verified = 0;
  let attempts = 0;
  const waits: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    const reply = (data: unknown) => Response.json({choices:[{message:{content:JSON.stringify(data)}}]});
    if (request.max_completion_tokens === 128) {
      if (++attempts === 2) return Response.json({error:{message:'tokens per minute'}}, {status:429,headers:{'retry-after':'1'}});
      verified++;
      return reply({accepted:[0,1,2,3,4,5]});
    }
    assert.equal(request.max_completion_tokens, 2770);
    assert.ok(!JSON.stringify(request.messages).includes('image_url'));
    const page = pages[generated++];
    return reply({questions:Array.from({length:6}, (_,i) => ({
      teamIndex:Math.floor(i/3), difficulty:['easy','medium','hard'][i%3],
      questionType:'direct_qa', prompt:'Which sample was recorded for task '+page.num+'-'+i+'?',
      sourceSnippet:page.text, answer:String(page.num), pageNumber:page.num, explanation:page.text,
    }))});
  });
  const all = [];
  for (const page of pages) {
    const params: Parameters<typeof generateCategoryMatrixBatch>[0] = {
      categoryPlan:{
        name:'Sample '+page.num, pageRange:{startPage:page.num,endPage:page.num},
        id:String(page.num), description:'Samples', iconKey:'science', accentColor:'blue',
        estimatedMaxQuestions:6, supportsEasy200:true, supportsMedium400:true, supportsHard600:true,
        sample200:'', sample400:'', sample600:'', topicCoverage:['Samples'], pantomimeSuitable:false,
      },
      visuals:[{id:'scan',visualType:'page_scan',caption:'page',pageNumber:page.num,
        boundingBox:[0,0,1000,1000],imageBase64:'data:image/png;base64,aGVsbG8='}],
      categoryNumber:page.num, totalCategories:3, teamCount:2,
      selectedDifficulties:['easy','medium','hard'], sourceText:pages.map(p=>p.text).join('\n'),
      pages, sourceUnits:[], analysis:{hypotheticalSections:[]}, ageGroup:'mixed', totalPages:3, avoidPrompts:[],
    };
    const questions = await lessonWait.run(n => waits.push(n), () => generateCategoryMatrixBatch(params));
    assert.equal(questions.length, 6);
    assert.ok(questions.every(q => q.pageNumber === page.num));
    all.push(...questions);
  }
  assert.deepEqual([generated, verified, all.length], [3,3,18]);
  assert.deepEqual(waits, [1]);
});

test('multipart filenames preserve Arabic and narrow spaces', async () => {
  const {decodeUploadName} = await import('./uploadName');
  const name = 'وصف الجنة 12.36.37\u202fPM.png';
  assert.equal(decodeUploadName(Buffer.from(name).toString('latin1')), name);
  assert.equal(decodeUploadName(name), name);
  assert.equal(decodeUploadName('café.png'), 'café.png');
});

test('NVIDIA fallback stays inside an opted-in board, including verification', async t => {
  const {withQuestionFallback, requestLessonJson} = await import('./questionProvider');
  const old = process.env;
  process.env = {...old, GROQ_API_KEY:'mock', NVIDIA_API_KEY:'mock'};
  t.after(() => {process.env = old});
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const host = new URL(url).host;
    calls.push(host);
    if (host === 'api.groq.com') return Response.json({error:{message:'tokens per day'}}, {status:429});
    return Response.json({choices:[{message:{content:'{"accepted":[0]}'}}]});
  });
  const ask = () => requestLessonJson({contents:'test',config:{responseMimeType:'application/json'}});
  const alerts: string[] = [];
  await withQuestionFallback(true, message => alerts.push(message), async () => {
    assert.deepEqual(JSON.parse(await ask()).accepted, [0]);
    await ask();
  });
  await assert.rejects(ask(), /429/);
  assert.equal(alerts.length,1);
  assert.deepEqual(calls,['api.groq.com','integrate.api.nvidia.com','integrate.api.nvidia.com','api.groq.com']);
});

test('a changed name cannot pass based on high word overlap', async () => {
  const {normalizeGeminiQuestionList} = await import('./aiPdfEngine');
  const pages = [{num:1,text:'فقلت لمن هذا القصر فقالوا لعمر بن الخطاب فذكرت غيرته'}];
  const q = {prompt:'لمن كان القصر؟', answer:'عمر', difficulty:'easy' as const,
    questionType:'direct_qa' as const, pageNumber:1, sourceSnippet:pages[0].text};
  assert.equal(normalizeGeminiQuestionList([q],pages,false).length,1);
  assert.equal(normalizeGeminiQuestionList([{...q,sourceSnippet:q.sourceSnippet.replace('الخطاب','الحطاب')}],pages,false).length,0);
});

test('local fallback takes over on 429 and uses only current document passages', async t => {
  const {withQuestionFallback, requestLessonJson} = await import('./questionProvider');
  const old = process.env;
  process.env = {...old, GROQ_API_KEY:'mock', LESSON_OLLAMA_MODEL:'local-test'};
  t.after(() => {process.env = old});
  const calls:string[] = [];
  t.mock.method(globalThis, 'fetch', async (url:string, init:RequestInit) => {
    calls.push(new URL(url).hostname);
    if (url.includes('api.groq.com')) return Response.json({error:{message:'tokens per day'}},{status:429});
    const input = JSON.parse(JSON.parse(String(init.body)).messages[1].content);
    const word = input.passages[0].text.split(' ').at(-1);
    return Response.json({message:{content:JSON.stringify({items:[{source:0,answer:word}]})}});
  });
  const notices:string[]=[];
  for (const [index, word] of ['الشتاء','الصيف'].entries()) {
    const text = 'تبدأ العطلة في فصل '+word;
    const request = {contents:'test', config:{}, localBatch:{
      key:'slots' as const,ageGroup:'mixed',avoid:[],pages:[{num:index+1,text}],
      slots:[{categoryId:'cat',categoryName:'الفصول',teamIndex:0,difficulty:'easy'}],
    }};
    await withQuestionFallback(false,m=>notices.push(m),async()=>{
      const {slots:[item]}=JSON.parse(await requestLessonJson(request));
      assert.equal(item.pageNumber,index+1);
      assert.equal(item.answer,word);
      assert.equal(item.sourceSnippet,text);
      assert.ok(!item.prompt.includes(word));
      await requestLessonJson(request);
    });
  }
  assert.equal(notices.length,2);
  assert.deepEqual(calls,Array(2).fill(['api.groq.com','127.0.0.1','127.0.0.1']).flat());
});

test('empty text and OCR metadata alone do not create local evidence', async () => {
  const {passages}=await import('./localBoard');
  assert.deepEqual(passages([{num:1,text:'اسم الملف: x.png\n[وصف الشكل: نص مستخرج بواسطة Groq Vision]'}]),[]);
});

test('rejects truncated answers and non-person replies to attribution questions', async () => {
  const {plausibleAnswer}=await import('./localBoard');
  assert.equal(plausibleAnswer('من قال ذلك؟','وهو الموز'),false);
  assert.equal(plausibleAnswer('من قال ذلك؟','ابن قتيبة'),true);
  assert.equal(plausibleAnswer('ما وصف الشجرة؟','شجر عظام طوال وهو'),false);
  assert.equal(plausibleAnswer('ما وصف الشجرة؟','شجر عظام طوال'),true);
});

test('Groq recovers from an empty, malformed or truncated reply, keeping the JSON contract', async t => {
  const {groqLesson}=await import('./groq');
  const old=process.env;
  process.env={...old,GROQ_API_KEY:'mock',GROQ_MODEL:'qwen/qwen3.8-27b'};
  t.after(()=>{process.env=old;});
  const cases=[['stop',''],['stop','{"title":'],['length','{"title":"partial"}']];
  const limits:number[]=[];
  t.mock.method(globalThis,'fetch',async (_:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    assert.equal(body.response_format.json_schema.strict,true);
    const i=limits.length;
    limits.push(body.max_completion_tokens);
    const [finish_reason,content]=i%2===0 ? cases[i/2] : ['stop','{"title":"ok"}'];
    return Response.json({choices:[{finish_reason,message:{content}}]});
  });
  for(const _ of cases) {
    const result=await groqLesson({contents:'lesson',config:{responseMimeType:'application/json',maxOutputTokens:500,
      responseJsonSchema:{type:'object',properties:{title:{type:'string'}},required:['title'],additionalProperties:false}}});
    assert.deepEqual(JSON.parse(result),{title:'ok'});
  }
  assert.deepEqual(limits,[500,500,500,500,500,1000]);
});

test('an empty summary switches providers only with consent and does not affect later requests', async t=>{
  const {requestLessonJson,withLessonFallback}=await import('./questionProvider');
  const old=process.env;
  process.env={...old,GROQ_API_KEY:'mock',NVIDIA_API_KEY:'mock',LESSON_OLLAMA_MODEL:''};
  t.after(()=>{process.env=old;});
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    const host=new URL(url).hostname;
    calls.push(host);
    return Response.json({choices:[{message:{content:host==='api.groq.com'?'':'{"title":"lesson"}'}}]});
  });
  const ask=()=>requestLessonJson({contents:'summary',config:{responseMimeType:'application/json'}});
  assert.equal(JSON.parse(await withLessonFallback(true,ask)).title,'lesson');
  await assert.rejects(withLessonFallback(false,ask),/رد فارغ/);
  assert.deepEqual(calls,['api.groq.com','api.groq.com','integrate.api.nvidia.com','api.groq.com','api.groq.com']);
});

test('gap repairs cannot split Arabic words or present uncertain verse transcriptions', async ()=>{
  const {validGap,missingGapContext}=await import('./localBoard');
  assert.equal(validGap('Mercury orbits the Sun.','Mercury orbits the Sun'),false);
  assert.equal(missingGapContext('أكمل العبارة من الدرس: «ــــــ.»'),true);
  assert.equal(missingGapContext('أكمل العبارة من الدرس: «Solar System | Jupiter ــــــ.»'),true);
  assert.equal(validGap('المدينة محاطة بالجبال','جبال'),false);
  assert.equal(validGap('المدينة القديمة محاطة بالجبال','بالجبال'),true);
  assert.equal(validGap('نص بين قوسين ﴿كلمة﴾','كلمة'),false);
});
