# يمكن هاي

لتشغيل اللعبة محليًا بعد تثبيت الاعتماديات، استخدم `npm run dev`. يبدأ الخادم من [server.ts](server.ts) وتبدأ الواجهة من [App.tsx](src/App.tsx).

## أين أعدّل؟

| المطلوب | الملفات |
| --- | --- |
| إعداد الفرق والفئات | [LobbySetup](src/components/LobbySetup.tsx) و[مجموعات الفئات](src/game/categoryGroups.ts) |
| عرض المباراة والانتقال بين مراحلها | [GameArena](src/components/GameArena.tsx) |
| ملء الشاشة ومقاطع التركيز وزمن الطيبين والكلمات المعكوسة وتنسيق النصوص | [مكونات المباراة](src/components/arena/) |
| صور الفئات | [CategoryArtwork](src/components/CategoryArtwork.tsx) و[اختيار الصور](src/utils/gameAssets.ts) |
| قواعد اللعب والتوقيت والنقاط | [المحرك](src/game/engine.ts) و[الساعة](src/game/arenaClock.ts) و[عرض النقاط](src/game/scorePresentation.ts) |
| بنوك الأسئلة وتدويرها | [ملفات الخادم](server/) و[تجميع البنوك](server/curatedQuestionBanks.ts) و[التدوير](server/curatedQuestionRotation.ts) |
| إنشاء الأسئلة من PDF | [واجهة الاستيراد](src/components/PdfStudio.tsx) و[المعالجة](server/aiPdfEngine.ts) |
| استوديو الدروس التجريبي | [التشغيل والرجوع والاختبارات](docs/pdf-studio-v2-models.md) و[الواجهة](src/components/PdfStudioV2.tsx) و[الخادم](server/studio/) |
| مراجعات المحتوى | [معايير التدقيق](quality-audit/01-rubric.md) و[سجل التقدم](quality-audit/02-progress.json) و[تقارير الوسائط](docs/) |

## فحوصات التطوير

- `npm run lint` لفحص أنواع البيانات.
- `npm run build` لبناء الواجهة.
- `npm run test:difficulty` لفحص تصنيف الصعوبة.
- `node --import tsx --test src/game/engine.test.ts` لفحص قواعد اللعب.
