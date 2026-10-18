import { ArcadeRewardService, rewardDay } from './reward-engine.js';
import { MongoArcadeStore } from './mongo-store.js';
import { getArcadeConfig } from './config.js';

function errorStatus(message){if(message==='authentication_required'||message==='verified_xl1_wallet_required')return 401;if(message==='session_not_found')return 404;if(message==='nothing_to_cash_out')return 409;if(message.includes('requires_mongodb')||message==='xl1_verification_unavailable')return 503;return 400;}
export function registerXL1ArcadeRoutes(app,{getIdentity,getVerifiedWallet,rateLimit}={}){
  const config=getArcadeConfig();const store=new MongoArcadeStore();const service=new ArcadeRewardService({store,config});const limited=rateLimit||((_req,_res,next)=>next());
  app.get('/api/xl1-arcade/config',(_req,res)=>res.json(service.publicConfig()));
  app.get('/api/xl1-arcade/activity',limited,async(_req,res)=>{try{res.json({...service.publicConfig(),...(await store.publicStats(rewardDay(),config.dailyCap,config.mode))})}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  app.get('/api/xl1-arcade/me',limited,async(req,res)=>{try{const identity=await getIdentity(req);if(!identity)throw new Error('authentication_required');res.json({...await service.summary(identity.id),wallet:await getVerifiedWallet(identity.id)})}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  app.get('/api/xl1-arcade/balance',limited,async(req,res)=>{try{const identity=await getIdentity(req);if(!identity)throw new Error('authentication_required');res.json(await service.balance(identity.id))}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  app.post('/api/xl1-arcade/cashout',limited,async(req,res)=>{try{const identity=await getIdentity(req);if(!identity)throw new Error('authentication_required');await getVerifiedWallet(identity.id);res.json(await service.cashout(identity.id))}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  app.post('/api/xl1-arcade/sessions',limited,async(req,res)=>{try{const identity=await getIdentity(req);if(!identity)throw new Error('authentication_required');const wallet=await getVerifiedWallet(identity.id);const session=await service.start({identityId:identity.id,wallet,game:String(req.body?.game||'')});res.status(201).json({sessionId:session._id,nonce:session.nonce,mode:config.mode,state:session.state,expiresAt:session.expiresAt})}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  app.post('/api/xl1-arcade/sessions/:id/complete',limited,async(req,res)=>{try{const identity=await getIdentity(req);if(!identity)throw new Error('authentication_required');const reward=await service.complete({identityId:identity.id,sessionId:req.params.id,nonce:req.body?.nonce,rawScore:req.body?.rawScore});res.json({ok:true,reward})}catch(error){res.status(errorStatus(error.message)).json({error:error.message})}});
  return service;
}
