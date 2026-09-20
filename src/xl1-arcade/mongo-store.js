import { getMongoDb, isMongoEnabled } from '../lib/mongo.js';
import { unitsToDecimal } from './config.js';

export class MongoArcadeStore {
  constructor() { this.ready = null; }
  async collections() {
    if (!isMongoEnabled()) throw new Error('xl1_arcade_requires_mongodb');
    const db = await getMongoDb();
    if (!db) throw new Error('xl1_arcade_requires_mongodb');
    const sessions=db.collection(process.env.XL1_ARCADE_SESSIONS_COLLECTION||'xl1_arcade_sessions');
    const days=db.collection(process.env.XL1_ARCADE_LEDGER_COLLECTION||'xl1_arcade_reward_days');
    if(!this.ready)this.ready=Promise.all([sessions.createIndex({identityId:1,state:1}),sessions.createIndex({expiresAt:1},{expireAfterSeconds:86400}),days.createIndex({identityId:1,rewardDay:1},{unique:true})]);
    await this.ready; return {sessions,days};
  }
  async createSession(session){const{sessions}=await this.collections();await sessions.updateMany({identityId:session.identityId,game:session.game,state:'ACTIVE'},{$set:{state:'REJECTED',rejectionReason:'superseded',updatedAt:session.createdAt}});await sessions.insertOne(session);return session;}
  async getSession(id){const{sessions}=await this.collections();return sessions.findOne({_id:String(id)});}
  async getRewardBySession(id){const{days}=await this.collections();const doc=await days.findOne({'rewards.sessionId':String(id)},{projection:{rewards:{$elemMatch:{sessionId:String(id)}}}});return doc?.rewards?.[0]||null;}
  async reserveReward(input){
    const{sessions,days}=await this.collections();const requested=Number(input.requestedUnits);const cap=Number(input.capUnits);const rate=Number(input.rateUnits);const paused=input.status==='PAUSED';
    const base={sessionId:input.session._id,identityId:input.session.identityId,wallet:input.session.wallet,game:input.session.game,rawScore:input.rawScore,eligiblePoints:input.eligiblePoints,rateUnits:String(input.rateUnits),calculatedUnits:String(input.requestedUnits),rewardRate:unitsToDecimal(input.rateUnits),calculatedXl1:unitsToDecimal(input.requestedUnits),status:input.status,mode:input.mode,rewardDay:input.day,createdAt:input.now,paidAt:null,transactionHash:null};
    const key=`${input.session.identityId}:${input.day}`;
    const result=await days.findOneAndUpdate({_id:key,'rewards.sessionId':{$ne:input.session._id}},[
      {$set:{identityId:input.session.identityId,rewardDay:input.day,totalUnits:{$ifNull:['$totalUnits',0]},rewards:{$ifNull:['$rewards',[]]},__award:paused?0:{$min:[requested,{$max:[0,{$subtract:[cap,{$ifNull:['$totalUnits',0]}]}]}]}}},
      {$set:{totalUnits:{$add:['$totalUnits','$__award']},rewards:{$concatArrays:['$rewards',[{$mergeObjects:[base,{actualUnits:{$toString:'$__award'},actualXl1:{$let:{vars:{whole:{$floor:{$divide:['$__award',1000000]}},fraction:{$mod:['$__award',1000000]}},in:{$toString:{$divide:['$__award',1000000]}}}}}]}]]},updatedAt:input.now}},{$unset:'__award'}
    ],{upsert:true,returnDocument:'after'}).catch(async error=>{if(error?.code===11000)return null;throw error});
    let row=result?.rewards?.find(r=>r.sessionId===input.session._id)||await this.getRewardBySession(input.session._id);
    if(!row)throw new Error('reward_reservation_failed');
    // Normalize the display string from authoritative integer units rather than Mongo floating formatting.
    row={...row,actualXl1:unitsToDecimal(BigInt(row.actualUnits))};
    await sessions.updateOne({_id:input.session._id,state:'ACTIVE'},{$set:{state:input.status,completedAt:input.now,rawScore:input.rawScore,eligiblePoints:input.eligiblePoints}});
    return row;
  }
  async summary(identityId,day,cap){const{days}=await this.collections();const doc=await days.findOne({_id:`${identityId}:${day}`});const used=BigInt(doc?.totalUnits||0);return{rewardDay:day,eligiblePoints:(doc?.rewards||[]).reduce((n,r)=>n+Number(r.eligiblePoints||0),0),earnedXl1:unitsToDecimal(used),remainingXl1:unitsToDecimal(BigInt(cap)-used>0n?BigInt(cap)-used:0n),recent:(doc?.rewards||[]).slice(-10).reverse().map(r=>({...r,actualXl1:unitsToDecimal(BigInt(r.actualUnits||0))}))};}
  async publicStats(day,capUnits){const{days}=await this.collections();const docs=await days.find({}).toArray();const rewards=docs.flatMap(d=>d.rewards||[]);const today=rewards.filter(r=>r.rewardDay===day);const sum=rows=>rows.reduce((n,r)=>n+BigInt(r.actualUnits||0),0n);const walletTotals=[...rewards.reduce((map,r)=>map.set(r.wallet,(map.get(r.wallet)||0n)+BigInt(r.actualUnits||0)),new Map()).values()].sort((a,b)=>a<b?-1:a>b?1:0);const byGame=Object.fromEntries([...new Set(rewards.map(r=>r.game))].map(game=>[game,unitsToDecimal(sum(rewards.filter(r=>r.game===game)))]));const average=walletTotals.length?sum(rewards)/BigInt(walletTotals.length):0n;const median=walletTotals.length?walletTotals[Math.floor((walletTotals.length-1)/2)]:0n;const capHits=docs.filter(d=>BigInt(d.totalUnits||0)>=BigInt(capUnits)).length;return{distributedTodayXl1:unitsToDecimal(sum(today)),distributedLifetimeXl1:unitsToDecimal(sum(rewards)),rewardCount:rewards.length,uniqueRewardedWallets:walletTotals.length,byGame,averagePerRewardedWalletXl1:unitsToDecimal(average),medianPerRewardedWalletXl1:unitsToDecimal(median),percentRewardDaysAtCap:docs.length?Math.round(capHits/docs.length*1000)/10:0,distributorRunwayDays:null,recent:rewards.slice(-10).reverse().map(r=>({game:r.game,actualXl1:unitsToDecimal(BigInt(r.actualUnits||0)),status:r.status,transactionHash:r.transactionHash||null,createdAt:r.createdAt}))};}
}
