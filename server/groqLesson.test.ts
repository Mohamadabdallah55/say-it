import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

function textPdf(sentence:string) {
  const stream='BT /F1 12 Tf 42 700 Td ('+sentence+') Tj ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
  ];
  let pdf='%PDF-1.4\n';const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
  const xref=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(pdf+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
}

test('Groq lesson analysis keeps distinct PDF sources and propagates API failures',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'groq-lesson-test-'));
  process.env.YEMKEN_DATA_DIR=dir;
  process.env.GROQ_API_KEY='fixture-only';
  t.after(async()=>{await rm(dir,{recursive:true,force:true});delete process.env.GROQ_API_KEY;});
  let empty=false;
  let fail=false;let imageRequests=0;
  t.mock.method(globalThis,'fetch',async (_url:unknown,init?:RequestInit)=>{
    if(empty) return Response.json({choices:[{message:{content:""}}]});
    if(fail) return new Response('',{status:401});
    const body=JSON.parse(String(init?.body));
    assert.equal(body.model,'qwen/qwen3.8-27b');
    const content=JSON.stringify(body.messages);
    if(content.includes('image_url')) imageRequests++;
    const topic=content.includes('volcano')?'volcano':content.includes('ocean')?'ocean':'image';
    const output={title:topic,summary:topic,mainTopics:[topic],subTopics:[topic],
      suggestedCategories:[1,2,3,4,5].map(n=>({name:topic+' '+n,description:topic,topicCoverage:[topic]}))};
    return Response.json({choices:[{message:{content:content.includes('image_url')?'Readable image lesson text':JSON.stringify(output)},finish_reason:'stop'}]});
  });
  const {extractAndAnalyzeBatch}=await import('./pdfExtractorService');
  const a=await extractAndAnalyzeBatch({files:[{fileName:'ocean.pdf',mimeType:'application/pdf',buffer:textPdf('The ocean contains salt water and supports many marine organisms.')}]});
  const b=await extractAndAnalyzeBatch({files:[{fileName:'volcano.pdf',mimeType:'application/pdf',buffer:textPdf('A volcano releases molten rock and gases from beneath the earth.')}]});
  assert.notEqual(a.cachedText.fileHash,b.cachedText.fileHash);
  assert.match(a.cachedText.fullText,/ocean/);
  assert.match(b.cachedText.fullText,/volcano/);
  assert.notEqual(a.report.title,b.report.title);
  const {groqLesson}=await import('./groq');
  await groqLesson({contents:{parts:[{text:'OCR'},{inlineData:{mimeType:'image/png',data:'aGVsbG8='}}]},config:{}});
  assert.equal(imageRequests,1);
  empty=true;
  const original='Forest trees provide shelter and food for woodland animals, including birds.';
  const c=await extractAndAnalyzeBatch({files:[{fileName:'forest.pdf',mimeType:'application/pdf',buffer:textPdf(original)}]});
  assert.ok(c.report.warnings.some(w=>w.includes('Groq') && w.includes('التلخيص')));
  assert.match(c.cachedText.fullText,/Forest trees/);
  assert.doesNotMatch(c.cachedText.fullText,/volcano|ocean/);
  empty=false;
  fail=true;
  await assert.rejects(groqLesson({contents:'test',config:{}}),/401/);
  const {normalizeGeminiQuestionList}=await import('./aiPdfEngine');
  const pages=[{num:1,text:'The ocean contains salt water.'},{num:2,text:'A volcano releases molten rock.'}];
  const units=pages.map(p=>({...p,sourceFileName:'lesson.pdf',sourcePageNumber:p.num,unitType:'pdf_page' as const}));
  const questions=[
    {prompt:'What does the ocean contain?',answer:'Salt water',sourceSnippet:'The ocean contains salt water',pageNumber:1},
    {prompt:'What does a volcano release?',answer:'Molten rock',sourceSnippet:'A volcano releases molten rock',pageNumber:2},
    {prompt:'What is made of cheese?',answer:'The moon',sourceSnippet:'The moon is made of cheese',pageNumber:1},
    {prompt:'Empty evidence',answer:'Unknown',sourceSnippet:'',pageNumber:1},
  ];
  const accepted=normalizeGeminiQuestionList(questions.map(q=>({...q,difficulty:'easy' as const,questionType:'direct_qa' as const})),pages,false,[],units);
  assert.equal(accepted.length,2);
  assert.deepEqual(accepted.map(q=>q.pageNumber),[1,2]);
  fail=false;
  await t.test('a saved 17/18 job recovers from a truncated repair, keeping the other 17 slots',async t=>{
    const {saveGenerationJob,getGenerationJob}=await import('./storage');
    const {generateBoardFromPlan,planBoardFromPdf}=await import('./aiPdfEngine');
    const fileHash=a.report.fileHash;
    const levels=['easy','medium','hard'] as const;
    const categories=['Sea','Marine','Water'].map((name,i)=>({
      id:'cat_'+(i+1), name, topicCoverage:[name],pageRange:{startPage:1,endPage:1},
    }));
    const plan={fileHash,teamCount:2,recommendedCategoryCount:3,categories,selectedDifficulties:[...levels]};
    const questions=Array.from({length:17},(_,i)=>({
      categoryId:categories[Math.floor(i/6)].id,teamIndex:Math.floor(i/3)%2,difficulty:levels[i%3],
      status:'approved',prompt:'Fixture number '+i,answer:'answer '+i,
    }));
    const jobId='job_repair_fixture';
    const job={jobId,fileHash,analysis:a.report,plan,ageGroup:'mixed',selectedDifficulties:[...levels],
      addedCount:17,completedCategoryIds:categories.map(c=>c.id),rejectedCount:0,deck:{
        id:'fixture',questions,categories,pdfAnalysis:a.report,rejectedLog:[],
      }} as unknown as Parameters<typeof saveGenerationJob>[0];
    saveGenerationJob(job);
    const params={fileHash,analysis:a.report,plan:job.plan,ageGroup:job.ageGroup,resumeJobId:jobId};
    await assert.rejects(generateBoardFromPlan({...params,fileHash:b.report.fileHash}),/مختلف/);
    await assert.rejects(planBoardFromPdf({fileHash:'',analysis:{...a.report,fileHash:''},rawText:'   '}),/النص الأصلي/);
    let attempts=0;
    t.mock.method(globalThis,'fetch',async (_url:unknown,init:RequestInit)=>{
      const body=JSON.parse(String(init.body));
      const reply=(content:string)=>Response.json({choices:[{message:{content},finish_reason:'stop'}]});
      if (++attempts<=2) return reply('');
      if (attempts===3) {
        assert.match(body.messages[1].content[0].text,/passages/);
        return reply(JSON.stringify({questions:[{source:0,prompt:'What kind of water does the ocean contain?',answer:'salt water'}]}));
      }
      assert.equal(body.max_completion_tokens,128);
      return reply('{"accepted":[0]}');
    });
    const result=await generateBoardFromPlan(params);
    assert.equal(attempts,4);
    assert.deepEqual(result.deck.questions.slice(0,17),questions);
    assert.equal(result.deck.questions.length,18);
    const last=result.deck.questions[17];
    assert.deepEqual([last.categoryId,last.teamIndex,last.difficulty,last.pageNumber],['cat_3',1,'hard',1]);
    assert.match(last.sourceSnippet || '',/ocean contains salt water/);
    assert.equal(getGenerationJob(jobId)?.status,'completed');
  });
});
