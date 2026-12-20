import * as THREE from 'three';
import type { CampusAudioEngine } from '../audio/CampusAudioEngine';
import type { CombatVfx } from '../combat/CombatVfx';
import type { CollisionSystem } from '../controls/CollisionSystem';
import type { EventBus } from '../core/EventBus';
import type { PlayerStateMachine } from '../core/PlayerStateMachine';
import type { SpatialEntity, SpatialHashGrid } from '../core/SpatialHashGrid';
import type { NpcPopulationManager } from '../npc/NpcPopulationManager';
import type { NpcEntity } from '../npc/NpcTypes';
import { VehicleHijackSystem } from '../vehicles/VehicleHijackSystem';
import { BaseVehicle, type VehicleType } from '../vehicles/BaseVehicle';
import { disposeVehicleModels } from '../vehicles/VehicleModels';
import { TrafficLane } from '../vehicles/TrafficLane';
import { PLAYER_SPAWN } from '../data/campusData';

export interface DeliveryRaceSnapshot {
  active: boolean;
  timeRemaining: number;
  distMeters: number;
  destinationLabel: string;
}

const DELIVERY_TARGET: [number, number] = [425, 42]; // Shujuan Complex Entrance

export class VehicleManager {
  public readonly group = new THREE.Group();
  public readonly vehicles: BaseVehicle[] = [];
  public activeVehicle: BaseVehicle | null = null;
  public readonly hijack: VehicleHijackSystem;

  // Lao Zhou 60-second Express Delivery Challenge state
  public deliveryActive = false;
  public deliveryRemaining = 0;

  private readonly lanes: TrafficLane[] = [];
  private readonly headlight = new THREE.SpotLight('#fff1ce',0,36,0.46,0.52,1.65);
  private readonly temp = new THREE.Vector3();
  private readonly near: SpatialEntity[] = [];
  private readonly marks = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.157,1).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:'#25282d',transparent:true,opacity:0.54,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3}),128);
  private readonly mark = new THREE.Object3D();
  private cursor = 0;
  private trailTime = 0;
  private lastNight = false;
  private density = 1;
  private readonly rampCenter: [number,number] = [-166,338];

  constructor(
    private spatialGrid: SpatialHashGrid,
    private collision: CollisionSystem,
    private fsm: PlayerStateMachine,
    private npcManager: NpcPopulationManager,
    private audio: CampusAudioEngine,
    private vfx: CombatVfx,
    private eventBus: EventBus
  ) {
    this.group.name = 'CampusVehicles';
    this.hijack = new VehicleHijackSystem(this,collision,fsm,audio,eventBus);
    this.marks.count=0;
    this.marks.frustumCulled=false;
    this.marks.visible=false;
    this.marks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.headlight,this.headlight.target,this.marks);
    this.spawnCampusFleet();
    this.buildTrackJumpRamp();
  }

  private buildTrackJumpRamp(): void {
    const rampMat = new THREE.MeshStandardMaterial({ color: '#D97706', roughness: 0.72 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#FEF08A', roughness: 0.5 });
    const ramp = new THREE.Group();
    const wedge = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.4, 8.5), rampMat);
    wedge.rotation.x = -0.19;
    wedge.position.set(0, 0.25, 0);
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.06, 0.9), stripeMat);
    stripe.rotation.x = -0.19;
    stripe.position.set(0, 0.96, 3.6);
    ramp.add(wedge, stripe);
    ramp.position.set(this.rampCenter[0], 0, this.rampCenter[1]);
    this.group.add(ramp);
  }

  private canPark(v:BaseVehicle,x:number,z:number) {
    if (v.blocked(this.collision,x,z,v.heading)) return false;
    const s=Math.sin(v.heading), c=Math.cos(v.heading);
    const gap=v.spec.width+0.88;
    return !this.collision.isBlocked(x+c*gap,z-s*gap,0.82,v.y,true);
  }

  private spawnCampusFleet() {
    // Keep the gate axis and both lanes clear. Standalone parking spots are collision-checked.
    const parking: [string,VehicleType,number,number,number][] = [
      ['veh_bike_gate','bike',-365.6,-203.15,1.23], ['veh_board_gate','board',-359.7,-193.1,1.21],
      ['veh_scooter_gate','scooter',-328,-194.5,1.2], ['veh_car_gate','car',-320.3,-177.2,1.2],
      ['veh_shuttle_plaza','shuttle',-244,-151,1.2], ['veh_board_plaza','board',-276,-171,1.2],
      ['veh_bike_ginkgo','bike',-24,-242,1.55], ['veh_shuttle_ginkgo','shuttle',-8,-234,1.55],
      ['veh_scooter_ginkgo','scooter',18,-248,-1.4], ['veh_board_ginkgo','board',4,-241.4,1.57],
      ['veh_scooter_laozhou','scooter',108,-25,1.3], ['veh_bike_wending','bike',-154,-130,0.9],
      ['veh_board_library','board',-137,-115,1.1], ['veh_car_library','car',-140,-110,1.12],
      ['veh_bike_yihai','bike',-258,196,2.2], ['veh_shuttle_stadium','shuttle',-166,312,0],
      ['veh_board_stadium','board',-175,336,0], ['veh_bike_shujuan','bike',386,24,-1.6],
      ['veh_scooter_north','scooter',264,-178,2.8], ['veh_scooter_dorm','scooter',20,19,-0.45],
      ['veh_car_dorm','car',85,38,1.2], ['veh_shuttle_east','shuttle',553,95,-0.54],
      ['veh_car_east','car',561,100,2.59], ['veh_scooter_east','scooter',557,89,2.52],
      ['veh_board_teaching','board',427,44,2.5], ['veh_car_teaching','car',416,49,-0.39],
    ];
    for (const [id,type,x,z,heading] of parking) {
      const v = new BaseVehicle(id,type,x,this.collision.getGroundElevation(x,z),z,heading);
      if (!this.canPark(v,x,z)) {
        let found=false;
        for(let d=1;d<=18 && !found;d++) for(let i=0;i<12;i++) {
          const tx=x+Math.sin(i*Math.PI/6)*d, tz=z+Math.cos(i*Math.PI/6)*d;
          if (this.canPark(v,tx,tz)) {
            v.x=tx;v.z=tz;v.y=this.collision.getGroundElevation(tx,tz);found=true;break;
          }
        }
        if (!found) continue;
      }
      this.add(v);
    }
    // Road id, endpoints, usable metres, starting distance and m/s. Paired routes go in both directions.
    this.flow('gate','car',409744755,2,0,6,68,28,5.6,'angry');
    this.flow('gate_bike','bike',409744755,2,0,6,68,85,3.65,'timid');
    this.flow('north','scooter',409744771,0,3,5,175,36,5.9,'timid');
    this.flow('patrol_west','shuttle',409744771,0,3,5,175,242,6.15,'security');
    this.flow('library','car',409744771,3,4,6,183,34,7.2,'angry');
    this.flow('ginkgo','bike',1523408560,0,1,6,92,73,4.4,'timid');
    this.flow('dorm','scooter',1531175351,0,1,7,108,66,5.1,'angry');
    this.flow('south','shuttle',1518636148,2,4,8,266,82,5.9,'timid');
    this.flow('south_board','board',1518636148,2,4,8,266,318,3.7,'angry');
    this.flow('teaching','board',1518597560,0,2,6,109,51,3.95,'timid');
    this.flow('patrol_east','shuttle',927297488,2,0,7,110,87,6.1,'security');
    this.flow('east','car',588216233,0,1,6,73,48,6.3,'angry');
    this.flow('east_bike','bike',417924885,6,8,6,81,17,4.2,'timid');
  }

  private add(v:BaseVehicle) {
    v.sync(0,false,true);
    v.group.visible=false;
    this.group.add(v.group);
    this.vehicles.push(v);
    this.spatialGrid.upsert(v.handle);
  }

  private flow(id:string,type:VehicleType,road:number,i:number,j:number,start:number,end:number,offset:number,
    speed:number, mood:'timid'|'angry'|'security') {
    const v = new BaseVehicle('traffic_'+id,type,0,0,0,0);
    this.lanes.push(new TrafficLane(v,road,i,j,start,end,offset,speed));
    v.patrol = mood==='security';
    const name = v.patrol ? '电瓶车巡逻员' : type==='shuttle'?'摆渡车司机':type==='car'?'通勤车主':
      type==='board'?'滑板社同学':type==='bike'?'骑行社同学':'电驴骑手';
    v.driver=this.npcManager.addDriver('driver_'+id,name,mood);
    v.driver.ride=v;
    v.pushing=type==='board';
    this.add(v);
  }

  public findNearestVehicle(pos:THREE.Vector3,maxDist=3.8) {
    const near=this.spatialGrid.queryRadius(pos.x,pos.z,maxDist,'vehicle',this.near);
    let best:BaseVehicle|null=null, distance=Math.min(3.8,maxDist);
    for(let i=0;i<near.length;i++) {
      const v=near[i].ref as BaseVehicle;
      const d=Math.hypot(v.x-pos.x,v.z-pos.z);
      if (d>distance || Math.abs(v.y-pos.y)>1.3 || Math.abs(v.speed)>6 || v.reserved) continue;
      best=v;distance=d;
    }
    return best;
  }

  public nearestCyclist(pos:THREE.Vector3, closerThan:BaseVehicle|null) {
    let distance=closerThan ? Math.hypot(closerThan.x-pos.x,closerThan.z-pos.z) : 3.8;
    let cyclist:NpcEntity|null=null;
    const npcs=this.spatialGrid.queryRadius(pos.x,pos.z,distance,'npc',this.near);
    for(let i=0;i<npcs.length;i++) {
      const n=npcs[i].ref as NpcEntity;
      if(!n.active || n.ride || n.state!=='bike' || Math.abs(n.y-pos.y)>1.3 || Math.hypot(n.vx,n.vz)>6) continue;
      const d=Math.hypot(n.x-pos.x,n.z-pos.z);
      if(d<distance) {distance=d;cyclist=n;}
    }
    return cyclist;
  }

  // Only promote the instanced crowd bicycle to an independent vehicle on an F press.
  public interceptCyclist(n:NpcEntity) {
    const v=new BaseVehicle('rider_'+this.vehicles.length,'bike',n.x,n.y,n.z,n.heading);
    v.driver=n;
    n.ride=v;
    v.speed=Math.hypot(n.vx,n.vz);
    this.spatialGrid.remove(n.id);
    this.add(v);
    return v;
  }

  public releaseCyclist(v:BaseVehicle) {
    if (!v.driver || v.driver.state!=='bike') return;
    v.driver.ride=null;
    this.spatialGrid.remove(v.id);
    this.group.remove(v.group);
    this.vehicles.splice(this.vehicles.indexOf(v),1);
  }

  public startDeliveryChallenge(): void {
    this.deliveryActive = true;
    this.deliveryRemaining = 60;
    this.eventBus.emit('quest', {
      questId: 'laozhou_delivery',
      status: 'started',
      title: '老周 60 秒极速校园送件',
      detail: '骑上附近载具（按 F 上车）在 60 秒内送达【舒卷楼入口】！',
    });
    this.eventBus.emit('subtitle', {
      speaker: '外卖快递小哥老周',
      text: '太感谢啦！旁边滑板车和单车随便骑，60 秒内冲到东区舒卷楼门口就行！',
      speakerColor: '#F59E0B',
      duration: 4.0,
    });
  }

  public enterVehicle(v:BaseVehicle, pos:THREE.Vector3) {
    if (this.activeVehicle || v.driver) return false;
    this.activeVehicle=v;
    this.hijack.phase='DRIVING';
    v.reserved=false;
    v.group.visible=true;
    v.sync(0,this.lastNight,true);
    this.collision.setActiveVehicleId(v.id);
    this.fsm.transitionTo('DRIVING');
    pos.copy(v.seatPosition);
    this.audio.playIgnition(v.type);
    this.eventBus.emit('notice',{ title:v.label, body:'WASD 驾驶 · '+v.spec.hint+' · F 下车',duration:3.3 });
    return true;
  }

  public dismount(v:BaseVehicle,pos:THREE.Vector3,side=1) {
    for(let ring=0;ring<5;ring++) {
      for(let i=0;i<12;i++) {
        const a = i===0 ? 0 : i===1 ? Math.PI : (i-1)*Math.PI/6;
        const x = side*(v.spec.width+0.91+ring*0.88)*Math.cos(a);
        const z = (v.spec.length+0.98+ring*0.88)*Math.sin(a);
        v.point(x,0,z,this.temp);
        const y=this.collision.getGroundElevation(this.temp.x,this.temp.z);
        if (!this.collision.isBlocked(this.temp.x,this.temp.z,0.73,y,true,false,null)) {
          pos.set(this.temp.x,y,this.temp.z);
          return true;
        }
      }
    }
    return false;
  }

  public exitVehicle(pos:THREE.Vector3,pulled=false) {
    const v=this.activeVehicle;
    if (!v) return false;
    this.collision.setActiveVehicleId(null);
    if (!pulled && !this.dismount(v,pos)) pos.set(...PLAYER_SPAWN.position);
    v.speed=v.slip=v.steer=0;
    v.braking=v.isDrifting=v.pushing=v.standing=false;
    v.leftOpen=v.rightOpen=false;
    this.activeVehicle=null;
    v.claimant=null;
    this.headlight.intensity=0;
    this.audio.drivingSound(null,0,false,0);
    if (pulled) return true;
    this.hijack.reset();
    this.fsm.transitionTo('WALK');
    this.eventBus.emit('notice',{title:'已下车',body:'恢复步行探索',duration:1.3});
    return true;
  }

  public toggleDoor(left:boolean) {
    const v=this.activeVehicle;
    if (v?.type!=='car' || Math.abs(v.speed)>2.6) return;
    if (left) v.leftOpen=!v.leftOpen;
    else v.rightOpen=!v.rightOpen;
    this.audio.playDoor(left?v.leftOpen:v.rightOpen);
  }

  public cycleLights() {
    const v=this.activeVehicle;
    if (!v?.model.lights) return;
    v.lightMode = (v.lightMode+1)%4;
    this.eventBus.emit('notice',{title:v.label,body:['自动车灯','近光灯','远光灯','关闭前照灯'][v.lightMode],duration:1.2});
  }

  public triggerHorn() {
    const v=this.activeVehicle;
    if (!v) return;
    if (v.wide) this.audio.playCarHorn();
    else if(v.type==='bike') this.audio.playBikeBell();
    else if(v.type==='scooter') this.audio.playScooterHorn();
    else return;
    this.npcManager.scatterAheadOfHorn(v.x,v.z,Math.sin(v.heading),Math.cos(v.heading));
  }

  public getVehicleById(id:string) {
    return this.vehicles.find(v=>v.id===id);
  }

  private trails(v: BaseVehicle,dt:number) {
    this.trailTime+=dt;
    if (this.trailTime<0.044/this.density) return;
    const length=Math.min(1.47,Math.abs(v.speed)*this.trailTime+0.12);
    this.trailTime=0;
    for(let side=-1;side<=1;side+=2) {
      const p=v.point(0.88*side,0.078,-1.39,this.mark.position);
      this.mark.rotation.y=v.heading+v.slip;
      this.mark.scale.z=length;
      this.mark.updateMatrix();
      this.marks.setMatrixAt(this.cursor,this.mark.matrix);
      this.cursor=(this.cursor+1)%this.marks.instanceMatrix.count;
      this.marks.count=Math.min(this.marks.count+1,this.marks.instanceMatrix.count);
      this.vfx.emitTireSmoke(p.x,p.y,p.z);
    }
    this.marks.instanceMatrix.needsUpdate=true;
    this.marks.visible=true;
  }

  public drive(dt:number,pos:THREE.Vector3,throttle:number,steer:number,boost:boolean,space:boolean,night:boolean) {
    const v=this.activeVehicle!;
    if (v.drive(dt,throttle,steer,boost,space,this.collision)) this.audio.playHitImpact(false);
    if(v.jumped) {
      this.audio.playVaultWhoosh();
      if(v.type!=='board') this.eventBus.emit('notice',{title:'田径场特技飞跃',body:'落地后保持方向。',duration:1.8});
    }
    v.sync(dt,night,true);
    this.spatialGrid.upsert(v.handle);
    pos.copy(v.seatPosition);
    this.audio.drivingSound(v.type,Math.abs(v.speed),throttle>0,dt);
    if (v.isDrifting && v.velY===0) this.trails(v,dt);
    else this.trailTime=0;

    const beam=v.model.lights && v.beam;
    this.headlight.intensity=beam ? beam===2 ? 117 : 64 : 0;
    if (beam) {
      this.headlight.distance=beam===2 ? 53 : 28;
      this.headlight.angle=beam===2 ? 0.29 : 0.46;
      v.point(0,0.885,v.spec.length+0.095,this.headlight.position);
      v.point(0,0,beam===2?17:9,this.headlight.target.position);
    }
    return v;
  }

  public updateWorld(dt:number,playerPos:THREE.Vector3,night:boolean,density:number,wanted=false) {
    this.density=density;
    const indoor=this.fsm.isIndoorLibrary;
    for(let i=0;i<this.lanes.length;i++) {
      const route=this.lanes[i], v=route.vehicle;
      if (!v.driver) continue;
      const chasing=v.pursuing;
      route.tick(dt,playerPos,this.collision,v.group.visible,wanted);
      if (!chasing && v.pursuing) {
        this.audio.playCarHorn();
        this.eventBus.emit('subtitle',{speaker:'巡逻电瓶车',text:'前面的同学靠边停车！',speakerColor:'#60A5FA',duration:2.5});
      }
      if (v.type==='board') v.kick=(v.kick+dt*1.45)%1;
    }
    for(let i=0;i<this.vehicles.length;i++) {
      const v=this.vehicles[i];
      if (v===this.activeVehicle) continue;
      const dx=v.x-playerPos.x,dz=v.z-playerPos.z,d2=dx*dx+dz*dz;
      const visible=!indoor && d2<84*84;
      const detail=v.reserved || d2<(v.wide?34:26)**2;
      const changed=v.group.visible!==visible || v.model.detail.visible!==detail || night!==this.lastNight;
      v.group.visible=visible;
      const n=v.driver;
      if (n) {
        if (n.state==='bike' && v.reserved && v.speed>0) {
          v.speed=Math.max(0,v.speed-dt*17);
          v.braking=true;
          v.point(0,0,v.speed*dt,this.temp);
          if (!v.blocked(this.collision,this.temp.x,this.temp.z,v.heading)) {
            v.x=this.temp.x;v.z=this.temp.z;
          }
        }
        n.x=v.x;n.z=v.z;n.heading=v.heading;n.y=v.y;
        v.handle.x=v.x;v.handle.z=v.z;
        this.spatialGrid.upsert(v.handle);
      } else if (v.velY!==0) {
        v.gravity(dt,this.collision);
        v.sync(dt,night,detail);
      }
      if(visible && (n || changed || v.reserved || v.leftDoor>0 || v.rightDoor>0 || Math.abs(v.roll)+Math.abs(v.pitch)+Math.abs(v.bounce)>0.001)) {
        v.sync(dt,night,detail);
      }
    }
    this.lastNight=night;
    // Update Lao Zhou's 60-second Express Delivery Challenge
    if (this.deliveryActive) {
      this.deliveryRemaining -= dt;
      const dist = Math.hypot(playerPos.x - DELIVERY_TARGET[0], playerPos.z - DELIVERY_TARGET[1]);
      if (dist < 22) {
        this.deliveryActive = false;
        this.audio.playSwishCheer();
        this.vfx.emitSwishConfetti(playerPos.x, playerPos.y + 1.5, playerPos.z);
        this.eventBus.emit('quest', {
          questId: 'laozhou_delivery',
          status: 'completed',
          title: '极速校园送件达成！',
          detail: `剩余 ${this.deliveryRemaining.toFixed(1)} 秒送达舒卷楼！老周点赞五星好评！`,
        });
      } else if (this.deliveryRemaining <= 0) {
        this.deliveryActive = false;
        this.eventBus.emit('notice', {
          title: '⏰ 送件超时啦',
          body: '回南村路口找老周可以随时重新挑战！',
          duration: 3.5,
        });
      }
    }

  }

  public dispose() {
    this.marks.geometry.dispose();
    this.marks.material.dispose();
    this.marks.dispose();
    disposeVehicleModels();
  }

  public getDeliverySnapshot(playerPos: THREE.Vector3): DeliveryRaceSnapshot {
    return {
      active: this.deliveryActive,
      timeRemaining: Math.max(0, this.deliveryRemaining),
      distMeters: Math.round(Math.hypot(playerPos.x - DELIVERY_TARGET[0], playerPos.z - DELIVERY_TARGET[1])),
      destinationLabel: '舒卷楼入口',
    };
  }
}
