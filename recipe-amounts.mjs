const fractions = [[0,''],[.25,'1/4'],[1/3,'1/3'],[.5,'1/2'],[2/3,'2/3'],[.75,'3/4'],[1,'']];
const countUnits = ['個','本','枚','丁','片','かけ','切れ'];

const gramsText = grams => new Intl.NumberFormat('ja-JP',{maximumFractionDigits:2}).format(grams)+'g';

function countText(value, choices) {
  const whole = Math.floor(value);
  const remaining = value-whole;
  const [fraction,label] = choices.reduce((best,next) =>
    Math.abs(next[0]-remaining) < Math.abs(best[0]-remaining) ? next : best);
  const integer = whole+Number(fraction===1);
  return label && integer ? integer+'と'+label : label || String(integer);
}

const halfUnits = [fractions[0],fractions[3],fractions.at(-1)];

export function spoonAmount(grams, table) {
  if (!table?.['小さじ'] || !table['大さじ']) return null;
  const big = table['大さじ'];
  const small = table['小さじ'];
  if (Math.abs(grams-big/2)<1e-8) return { label:'大さじ1/2', grams:big/2 };
  if (grams>=big || grams>=small*2.75) {
    const count = Math.max(1,Math.round(grams/big*2)/2);
    return {label:'大さじ'+countText(count,halfUnits),grams:count*big};
  }
  if (grams>=small) {
    const count = Math.round(grams/small*2)/2;
    const weight = count*small;
    const label = Math.abs(weight-big/2)<1e-8?'大さじ1/2':'小さじ'+countText(count,halfUnits);
    return {label,grams:weight};
  }
  if (grams>=small/2) return {label:'小さじ1/2',grams:small/2};
  if (grams>=small/4) return {label:'小さじ1/4',grams:small/4};
  return {label:'少々',grams:null};
}

function liquidAmount(grams, density) {
  const volume = grams/density;
  if (volume<60) {
    const spoons = Math.min(3.5,Math.max(.25,Math.round(volume/15*2)/2));
    return '大さじ'+countText(spoons,spoons===.25?fractions:halfUnits);
  }
  const ml = Math.max(60,Math.round(volume/5)*5);
  return ml>=200 && ml%50===0 ? countText(ml/200,fractions)+'カップ（'+ml+'ml）' : ml+'ml';
}

export function cookingAmount(key, grams, measures) {
  if (!Number.isFinite(grams) || grams<=0) return { label:'', weight:'' };
  const table = measures[key];
  const precise = gramsText(grams);
  if (key==='butter' && grams%10===0) return {label:precise,weight:''};
  let label;
  if (['water','dashi','milk','soyMilk'].includes(key) && table?.ml) {
    label = liquidAmount(grams,table.ml);
  } else {
    const unit = countUnits.find(unit=>table?.[unit]);
    const count = unit ? grams/table[unit] : 0;
    const halves = count >= 1 || key === 'garlic' || key === 'ginger';
    const minimum = halves ? .5 : .25;
    label = count >= .125 ? countText(halves ? Math.max(minimum,Math.round(count*2)/2) : Math.max(minimum,count), halves ? halfUnits : fractions) + unit :
      spoonAmount(grams,table)?.label;
  }
  return label ? {label,weight:precise} : {label:precise,weight:''};
}

const measuredLiquid = /((?:かつお)?だし|(?:冷)?水)\s*(?:(大さじ|小さじ|カップ)\s*(\d+(?:と\d+\/\d+|\/\d+|[.]\d+)?)|(\d+(?:[.]\d+)?)\s*(ml|cc|カップ|l)(?![a-z]))/gi;

function toMl(prefix,portion,quantity,unit) {
  if (!prefix) return Number(quantity) * ({l:1000,カップ:200}[unit.toLowerCase()] ?? 1);
  const [whole,fraction] = portion.includes('と') ? portion.split('と') :
    portion.includes('/') ? ['0',portion] : [portion,'0/1'];
  const [numerator,denominator] = fraction.split('/').map(Number);
  return (Number(whole) + numerator / denominator) * {大さじ:15,小さじ:5,カップ:200}[prefix];
}

export function methodLiquids(steps, scale = 1) {
  const totals = new Map();
  const text = steps.join(' ').normalize('NFKC');
  for (const [,type,...amount] of text.matchAll(measuredLiquid)) {
    const key = type.endsWith('水') ? 'water' : 'dashi';
    totals.set(key,(totals.get(key) ?? 0) + toMl(...amount));
  }
  if (!totals.has('water') && /水を(?:加え|入れ|注|張)|水から(?:ゆで|茹で)|たっぷりの湯/.test(text)) {
    totals.set('water',null);
  }
  return [...totals].map(([key,ml])=>[key,ml == null ? '適量' : Math.round(ml*scale)+'ml']);
}

export function scaledMethodLiquids(step,scale) {
  if (scale===1) return step;
  return step.replace(measuredLiquid,(_match,label,prefix,portion,quantity,unit)=>
    label+Math.round(toMl(prefix,portion,quantity,unit)*scale)+'ml');
}
