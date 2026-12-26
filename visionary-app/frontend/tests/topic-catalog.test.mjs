import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleFor, exampleContent, exampleModels, teachingModel, exampleSubject } from '../src/lib/chapterExamples.js';
import { studyArt } from '../src/lib/studyArt.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonTitles } from '../src/lib/lessonCourses.js';
import { worldScenes } from '../src/lib/worldScenes.js';
import { projection } from '../src/lib/lessonProjection.js';

// UK-UBSE Class 12 English outline. Duplicate and truncated published titles
// are deliberate. This inventory never supplies application data or access.
const catalog={
  'Mathematics':[
    ["Relations and Functions","map"],
    ["Algebra","balance"],
    ["Calculus","slope"],
    ["Vectors and Three - Dimensional Geometry","vector"],
    ["Linear Programming","region"],
    ["Probability","chance"],
    ["Unit-I: Relations and Functions","map"],
    ["Inverse Trigonometric Functions","arcsin"],
    ["Matrices","matrix"],
    ["Determinants","area"],
  ],
  'Physics':[
    ["Electric Charges and Fields","field"],
    ["Electrostatic Potential and Capacitance","plates"],
    ["Current Electricity","current"],
    ["Moving Charges and Magnetism","tracks"],
    ["Magnetism and Matter","torque"],
    ["Electromagnetic Induction","flux"],
    ["Alternating Current","ac"],
    ["Electromagnetic Waves","spectrum"],
    ["Ray Optics and Optical Instruments","mirror"],
    ["Wave Optics","waves"],
    ["Dual Nature of Radiation and Matter","photon"],
    ["Atoms","atom"],
    ["Nuclei","decay"],
    ["Semiconductor Electronics","gate"],
  ],
  'Accountancy':[
    ["Accounting for Partnership Firms","partnership"],
    ["Accounting for Companies","shares"],
    ["Analysis of Financial Statements","liquidity"],
    ["Cash Flow Statement","cashflow"],
    ["Computerized Accounting","ledger"],
    ["Computerised Accounting","ledger"],
  ],
  'Biology':[
    ["Sexual Reproduction in Flowering Plants","flower"],
    ["Human Reproduction","human"],
    ["Reproductive Health","health"],
    ["Principles of Inheritance and Variation","inheritance"],
    ["Molecular Basis of Inheritance","dna"],
    ["Evolution","evolution"],
    ["Human Health and Diseases","immunity"],
    ["Microbes in Human Welfare","microbes"],
    ["Biotechnology - Principles and Processes","biotech"],
    ["Biotechnology and its Applications","applications"],
    ["Organisms and Populations","population"],
    ["Ecosystem","ecosystem"],
    ["Biodiversity and its Conservation","diversity"],
  ],
  'Business Studies':[
    ["Nature and Significance of Management","managing"],
    ["Principles of Management","principles"],
    ["Business Environment","environment"],
    ["Planning","planning"],
    ["Organising","organising"],
    ["Staffing","staffing"],
    ["Directing","directing"],
    ["Controlling","controlling"],
    ["Financial Management","financing"],
    ["Financial Markets","markets"],
    ["Marketing","marketing"],
    ["Consumer Protection","protection"],
  ],
  'Chemistry':[
    ["Solutions","solution"],
    ["Electrochemistry","electrochem"],
    ["Chemical Kinetics","kinetics"],
    ["d -and f -Block Elements","blocks"],
    ["Coordination Compounds","complex"],
    ["Haloalkanes and Haloarenes","halogen"],
    ["Alcohols, Phenols and Ethers","alcohol"],
    ["Aldehydes, Ketones and Carboxylic Acids","carbonyl"],
    ["Amines","amine"],
    ["Biomolecules","biomolecule"],
    ["Unit 1: Solutions","solution"],
  ],
  'Economics':[
    ["National Income and Related Aggregates","income"],
    ["6. Money and Banking","banking"],
    ["Money and Banking","banking"],
    ["7. Determination of Income and Employment","employment"],
    ["Determination of Income and Employment","employment"],
    ["8. Government Budget and the Economy","budget"],
    ["Government Budget and the Economy","budget"],
    ["9. Balance of Payments","payments"],
    ["Balance of Payments","payments"],
    ["Introduction","scarcity"],
    ["Consumer’s Equilibrium and Demand","demand"],
    ["Producer Behaviour and Supply","supply"],
    ["Forms of Market and Price Determination under perfect competition with simple","market"],
    ["applications","ceiling"],
  ],
  'English':[
    ["The Last Lesson","lastlesson"],
    ["Lost Spring","lostspring"],
    ["Deep Water","deepwater"],
    ["The Rattrap","rattrap"],
    ["Indigo","indigo"],
    ["Poets and Pancakes","studio"],
    ["The Interview","interview"],
    ["Going Places","places"],
    ["My Mother at Sixty-Six","sixtysix"],
    ["Keeping Quiet","quiet"],
    ["A Thing of Beauty","beauty"],
    ["A Roadside Stand","stand"],
    ["Aunt Jennifer’s Tigers","tigers"],
    ["The Third Level","thirdlevel"],
    ["The Tiger King","tigerking"],
    ["Journey to the End of the Earth","antarctic"],
    ["The Enemy","enemy"],
    ["On the Face of It","face"],
    ["Memories of Childhood","memories"],
    ["The Cutting of My Long Hair","longhair"],
    ["We Too are Human Beings","humanbeings"],
  ],
  'Geography':[
    ["Human Geography","landscape"],
    ["The World Population Density Distribution and Growth","density"],
    ["Human Development","wellbeing"],
    ["Primary Activities","harvest"],
    ["Secondary Activities","factory"],
    ["Tertiary and Quaternary Activities","services"],
    ["Transport, Communication and Trade","transport"],
    ["International Trade","trade"],
    ["Book-India People and Economy","regions"],
    ["Population Distribution Density Growth and Composition","composition"],
    ["Human Settlements","settlement"],
  ],
  'History':[
    ["Bricks, Beads and Bones","strata"],
    ["Kings, Farmers and Towns","kingdoms"],
    ["Kingship, Caste and class","roles"],
    ["Thinkers, Beliefs and Buildings","stupa"],
    ["Through the eyes of Travellers","journeys"],
    ["Bhakti-Sufi Traditions","traditions"],
    ["centuries)","centuries"],
    ["An Imperial Capital – Vijayanagar (c. fourteenth to sixteenth centuries)","capitalcity"],
    ["Empire (c. sixteenth-seventeenth centuries)","agrarian"],
  ],
  'Home Science':[
    ["WORK, LIVELIHOOD AND CAREER","career"],
    ["NUTRITION, FOOD SCIENCE AND TECHNOLOGY Chapter","nutrition"],
    ["HUMAN DEVELOPMENT AND FAMILY","family"],
    ["FABRIC AND APPAREL","fabric"],
    ["RESOURCE MANAGEMENT","resources"],
    ["COMMUNICATION AND EXTENSION","outreach"],
    ["NUTRITION, FOOD SCIENCE AND TECHNOLOGY","nutrition"],
    ["HUMAN DEVELOPMENT AND FAMILY STUDIES","family"],
  ],
  'Political Science':[
    ["The End of Bipolarity","bipolar"],
    ["Contemporary Centres of Power","centres"],
    ["Contemporary South Asia","southasia"],
    ["International Organizations","forum"],
    ["Security in the Contemporary World","security"],
    ["Environment and Natural Resources","commons"],
    ["Globalisation","global"],
    ["Challenges of Nation-Building","nation"],
    ["Era of One-Party Dominance","dominance"],
    ["Politics of Planned Development","planned"],
    ["India’s External Relations","external"],
    ["Challenges to and Restoration of the Congress System","restoration"],
    ["The Crisis of Democratic Order","crisis"],
    ["Regional Aspirations","regional"],
    ["Recent Developments in Indian Politics","coalition"],
  ],
  'Psychology':[
    ["Variations in Psychological Attributes","variation"],
    ["Self and Personality","self"],
    ["Meeting Life Challenges","challenges"],
    ["Psychological Disorders","patterns"],
    ["Therapeutic Approaches","approaches"],
    ["Attitude and Social Cognition","attitude"],
    ["Social Influence and Group Processes","influence"],
  ],
  'Sociology':[
    ["Introducing Indian Society","society"],
    ["The Demographic Structure of Indian Society","demography"],
    ["3. Social Institutions: Continuity and Change","institutions"],
    ["Social Institutions: Continuity and Change","institutions"],
    ["5. Patterns of Social Inequality and Exclusion","inequality"],
    ["Patterns of Social Inequality and Exclusion","inequality"],
    ["6. The Challenges of Cultural Diversity","plurality"],
    ["The Challenges of Cultural Diversity","plurality"],
    ["7. Suggestions for Project Work","projectwork"],
    ["Suggestions for Project Work","projectwork"],
    ["Structural Change","structural"],
    ["9. Cultural Change","cultural"],
    ["Cultural Change","cultural"],
    ["11.Change and Development in Rural Society","rural"],
    ["12. Change and Development in Industrial Society","industrial"],
    ["Change and Development in Industrial Society","industrial"],
    ["15. Social Movements","movements"],
    ["Social Movements","movements"],
  ],
};

test('all 169 published chapter entries open their authored model in both roles',()=>{
  assert.equal(Object.keys(catalog).length,14);
  assert.equal(Object.values(catalog).flat().length,169);
  const errors=[];
  for(const [subject,entries] of Object.entries(catalog)) {
    const course=studyArt({subject});
    for(const [title,key] of entries) {
      const student=exampleFor(title,course),teacher=teachingModel(title,course);
      if(student!==key || teacher!==key || exampleSubject(key)!==course)
        errors.push({title,course,key,student,teacher,actualCourse:exampleSubject(key)});
    }
  }
  assert.deepEqual(errors,[]);
});

test('teacher search aliases and localized activities reopen within the intended subject',()=>{
  for(const [key,title] of Object.entries(lessonTitles)) for(const alias of title.split(' · ')) {
    assert.equal(teachingModel(alias,exampleSubject(key)),key,alias);
    assert.equal(exampleFor(alias,exampleSubject(key)),key,alias);
  }
  for(const key of exampleModels) for(const lang of ['en','hi','bn']) {
    const {name}=exampleContent(key,lang);
    assert.equal(teachingModel(name),key,name);
    assert.equal(teachingModel(name,exampleSubject(key)),key,name);
  }
  assert.equal(teachingModel('A ceiling on prices','physics'),undefined);
  assert.equal(teachingModel('Applications of Price Controls','mathematics'),undefined);
});

test('the customer sends orders and payment in the opposite direction to deliveries',()=>{
  function routes(scene,setting) {
    const s=projection({},600,340,{yaw:0,pitch:0,zoom:1});
    const directions=[];
    s.arrow=([start],[end])=>{if(start!==end) directions.push(Math.sign(end-start));};
    worldScenes[scene](s,setting,0);
    return directions;
  }
  assert.deepEqual(routes('services',0),[-1]);
  assert.deepEqual(routes('services',1),[1]);
  assert.deepEqual(routes('transport',0),[1]);
  assert.deepEqual(routes('transport',1),[-1]);
  assert.deepEqual(routes('transport',2),[1,-1]);
});

test('learner checks, teacher answers and each reading remain aligned in all languages',()=>{
  for(const model of exampleModels) {
    const base=exampleContent(model,'en');
    for(const lang of ['en','hi','bn']) {
      const activity=lessonContent(model,lang);
      const frames=lessonFrames(model,activity,lang);
      assert.equal(activity.correct,base.correct,model+' '+lang);
      assert.equal(activity.results.length,base.results.length,model+' '+lang);
      assert.equal(new Set(activity.choices).size,activity.choices.length,model+' '+lang);
      assert.equal(new Set(activity.settings).size,activity.settings.length,model+' '+lang);
      assert.ok(activity.question && activity.choices[activity.correct] && activity.why && activity.brief,model);
      assert.ok(frames.every(row=>row.text && !/undefined|\[object Object\]/.test(row.text)),model);
    }
  }
});
