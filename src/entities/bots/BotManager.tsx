import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BOT_MAG_SIZE,
  applyBotDamage,
  assignBotRoundStrategy,
  createBotAgent,
  createBotStepOutput,
  notifyBotOfNoise,
  pickRoundStrategy,
  resetBotAgent,
  stepBotFSM,
  type BotAgent,
  type BotStepContext,
} from '@core/ai/botFSM';
import { DUST2_NAV_GRAPH } from '@core/ai/navGraph';
import {
  DEFAULT_VISION_HZ,
  StaggeredVisionScheduler,
  type PerceivedEntity,
} from '@core/ai/perception';
import { gameEvents, liveFrameState, useUiStore } from '@core/runtimeStore';
import type { HitboxZone, Team, Vec3 } from '@core/types';
import { raycastBox, raycastSphere, raycastTargets } from '@core/weapons/ballistics';
import { computeZoneDamage, getWeaponDefinition } from '@core/weapons/weaponCatalog';
import { matchRuntime } from '@entities/match/matchRuntime';
import {
  targetRegistry,
  type ShootableTarget,
  type TargetHitInfo,
} from '@entities/weapons/targetRegistry';
import { raycastBlocks, raycastWorldBoxes } from '@world/map/dust2Layout';
import { CT_SPAWN_SLOTS, T_SPAWN_SLOTS } from '@world/zones/zones';
import {
  BotVisual,
  createEmptyBotBoneRefs,
  syncBotVisualAndHitboxes,
  useBotSharedAssets,
  type BotBoneRefs,
} from './BotVisual';

const T_BOT_NAMES = ['BOT Viper', 'BOT Scorch', 'BOT Jackal', 'BOT Mirage', 'BOT Nomad'] as const;
const CT_BOT_NAMES = ['BOT Ward', 'BOT Rook', 'BOT Atlas', 'BOT Bishop', 'BOT Sentinel'] as const;

interface BotEntry {
  agent: BotAgent;
  boneRefs: BotBoneRefs;
  shootable: ShootableTarget;
  spawnPos: Vec3;
  spawnYaw: number;
}

// ============================================================================
// Pre-allocated module scratch objects (STRICTLY ZERO allocations in useFrame)
// ============================================================================
const _losDir: Vec3 = { x: 0, y: 0, z: -1 };
const _stepOut = createBotStepOutput();
const _playerTorsoCenter: Vec3 = { x: 0, y: 0, z: 0 };
const _playerTorsoHalfExtents: Vec3 = { x: 0.24, y: 0.34, z: 0.20 };
const _playerLegsCenter: Vec3 = { x: 0, y: 0, z: 0 };
const _playerLegsHalfExtents: Vec3 = { x: 0.20, y: 0.40, z: 0.18 };
const _playerHitNormal: Vec3 = { x: 0, y: 0, z: 1 };
const _shotOriginCopy: Vec3 = { x: 0, y: 0, z: 0 };
const _shotDirCopy: Vec3 = { x: 0, y: 0, z: -1 };
const _playerHitOut: { distance: number; zone: HitboxZone } = { distance: 0, zone: 'torso' };
const _fsmContext: BotStepContext = {
  matchPhase: 'FreezeTime',
  bombState: 'Idle',
  bombPosition: { x: 18, y: 0.9, z: -26 },
  shouldRunVisionCheck: false,
  candidates: [],
  hasLineOfSight: hasWorldLineOfSight,
  anotherCtDefusing: false,
  graph: DUST2_NAV_GRAPH,
};

function hasWorldLineOfSight(from: Vec3, to: Vec3): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.08) return true;
  _losDir.x = dx;
  _losDir.y = dy;
  _losDir.z = dz;
  const hit = raycastWorldBoxes(from, _losDir, dist - 0.12, raycastBlocks);
  return hit === null;
}

function raycastPlayerHitboxes(
  origin: Vec3,
  unitDir: Vec3,
  maxDistance: number
): { distance: number; zone: HitboxZone } | null {
  let bestDist = maxDistance;
  let bestZone: HitboxZone | null = null;

  // Head sphere
  const headT = raycastSphere(origin, unitDir, bestDist, liveFrameState.playerHeadWorldPos, 0.16);
  if (headT !== null && headT < bestDist) {
    bestDist = headT;
    bestZone = 'head';
  }

  // Torso box (directly below head, follows crouch height automatically)
  const feetY = liveFrameState.playerWorldPos.y;
  const headY = liveFrameState.playerHeadWorldPos.y;
  const bodySpan = Math.max(0.75, headY - feetY);

  _playerTorsoCenter.x = liveFrameState.playerHeadWorldPos.x;
  _playerTorsoCenter.y = feetY + bodySpan * 0.66;
  _playerTorsoCenter.z = liveFrameState.playerHeadWorldPos.z;
  _playerTorsoHalfExtents.y = bodySpan * 0.21;

  const torsoT = raycastBox(
    origin,
    unitDir,
    bestDist,
    _playerTorsoCenter,
    _playerTorsoHalfExtents,
    _playerHitNormal
  );
  if (torsoT !== null && torsoT < bestDist) {
    bestDist = torsoT;
    bestZone = 'torso';
  }

  // Legs box
  _playerLegsCenter.x = liveFrameState.playerWorldPos.x;
  _playerLegsCenter.y = feetY + bodySpan * 0.24;
  _playerLegsCenter.z = liveFrameState.playerWorldPos.z;
  _playerLegsHalfExtents.y = bodySpan * 0.24;

  const legsT = raycastBox(
    origin,
    unitDir,
    bestDist,
    _playerLegsCenter,
    _playerLegsHalfExtents,
    _playerHitNormal
  );
  if (legsT !== null && legsT < bestDist) {
    bestDist = legsT;
    bestZone = 'legs';
  }

  if (bestZone !== null) {
    _playerHitOut.distance = bestDist;
    _playerHitOut.zone = bestZone;
    return _playerHitOut;
  }
  return null;
}

function syncAliveBotCounts(entries: readonly BotEntry[]): void {
  let aliveT = 0;
  let aliveCT = 0;
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i].agent;
    if (a.vitals.alive && a.state !== 'Dead') {
      if (a.team === 'T') aliveT += 1;
      else aliveCT += 1;
    }
  }
  matchRuntime.aliveBotsT = aliveT;
  matchRuntime.aliveBotsCT = aliveCT;
}

function buildRosterEntries(playerTeam: Team): BotEntry[] {
  // 3v3 default: 2 ally bots on player's team + 3 enemy bots on opposing team = 5 active bots
  // Always skip spawn slot 0 (reserved for the player)
  const tCount = playerTeam === 'T' ? 2 : 3;
  const ctCount = playerTeam === 'CT' ? 2 : 3;

  const entries: BotEntry[] = [];
  let globalIndex = 0;

  // Terrorist bots (slots 1..tCount)
  for (let slot = 0; slot < tCount; slot++) {
    const spawnSlot = T_SPAWN_SLOTS[(slot + 1) % T_SPAWN_SLOTS.length];
    const id = `bot-t-${slot}`;
    const name = T_BOT_NAMES[slot % T_BOT_NAMES.length];
    const agent = createBotAgent({
      id,
      name,
      botIndex: globalIndex++,
      teamSlotIndex: slot,
      team: 'T',
      spawnPosition: spawnSlot.position,
      spawnYaw: spawnSlot.yaw,
      // When player is CT, T bot #0 is the C4 bomb carrier
      isBombCarrier: playerTeam === 'CT' && slot === 0,
    });

    entries.push(createEntryFromAgent(agent, spawnSlot.position, spawnSlot.yaw));
  }

  // Counter-Terrorist bots (slots 1..ctCount)
  for (let slot = 0; slot < ctCount; slot++) {
    const spawnSlot = CT_SPAWN_SLOTS[(slot + 1) % CT_SPAWN_SLOTS.length];
    const id = `bot-ct-${slot}`;
    const name = CT_BOT_NAMES[slot % CT_BOT_NAMES.length];
    const agent = createBotAgent({
      id,
      name,
      botIndex: globalIndex++,
      teamSlotIndex: slot,
      team: 'CT',
      spawnPosition: spawnSlot.position,
      spawnYaw: spawnSlot.yaw,
    });

    entries.push(createEntryFromAgent(agent, spawnSlot.position, spawnSlot.yaw));
  }

  return entries;
}

function createEntryFromAgent(agent: BotAgent, spawnPos: Vec3, spawnYaw: number): BotEntry {
  const boneRefs = createEmptyBotBoneRefs();

  const shootable: ShootableTarget = {
    id: agent.id,
    team: agent.team,
    active: true,
    hitboxes: [
      {
        zone: 'head',
        shape: {
          kind: 'sphere',
          center: { x: spawnPos.x, y: spawnPos.y + 1.60, z: spawnPos.z },
          radius: 0.155,
        },
      },
      {
        zone: 'torso',
        shape: {
          kind: 'box',
          center: { x: spawnPos.x, y: spawnPos.y + 1.22, z: spawnPos.z },
          halfExtents: { x: 0.22, y: 0.28, z: 0.16 },
        },
      },
      {
        zone: 'legs',
        shape: {
          kind: 'box',
          center: { x: spawnPos.x, y: spawnPos.y + 0.44, z: spawnPos.z },
          halfExtents: { x: 0.20, y: 0.44, z: 0.16 },
        },
      },
    ],
  };

  return {
    agent,
    boneRefs,
    shootable,
    spawnPos: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
    spawnYaw,
  };
}

export interface BotManagerProps {
  resetSignal?: number;
}

/**
 * Manages 5 active tactical bots (3v3 with player), staggered vision time-slicing (6 Hz),
 * bone-coupled hitboxes registered in `targetRegistry`, auditory reaction to `NoiseEvent`s,
 * and bomb plant/defuse coordination with `matchRuntime`.
 * Strictly zero `new THREE.Vector3/Quaternion` and zero `setState` inside `useFrame`.
 */
export function BotManager({ resetSignal = 0 }: BotManagerProps) {
  const playerTeam = useUiStore((s) => s.playerTeam);
  const sharedAssets = useBotSharedAssets();

  const entries = useMemo<BotEntry[]>(() => buildRosterEntries(playerTeam), [playerTeam]);
  const entriesRef = useRef<BotEntry[]>(entries);
  entriesRef.current = entries;

  const botShootablesRef = useRef<ShootableTarget[]>([]);
  const entriesByIdRef = useRef<Map<string, BotEntry>>(new Map());
  const candidatesRef = useRef<PerceivedEntity[]>([]);
  const schedulerRef = useRef<StaggeredVisionScheduler>(
    new StaggeredVisionScheduler(entries.length, DEFAULT_VISION_HZ, 1)
  );

  // Wire targetRegistry, onHit handlers, noise listener, and matchRuntime flags
  useEffect(() => {
    const mapById = new Map<string, BotEntry>();
    const shootables: ShootableTarget[] = [];

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      mapById.set(entry.agent.id, entry);
      shootables.push(entry.shootable);

      entry.shootable.onHit = (hit: TargetHitInfo) => {
        const origin =
          hit.attackerId === 'player'
            ? liveFrameState.playerHeadWorldPos
            : hit.point;
        const dmg = applyBotDamage(
          entry.agent,
          hit.attackerTeam,
          hit.damage,
          hit.zone,
          origin,
          false
        );
        if (!dmg.applied) return;

        gameEvents.emit('damage', {
          attackerId: hit.attackerId,
          attackerTeam: hit.attackerTeam,
          victimId: entry.agent.id,
          victimTeam: entry.agent.team,
          weaponId: hit.weaponId,
          zone: hit.zone,
          damage: dmg.hpDamage,
          origin: { x: origin.x, y: origin.y, z: origin.z },
          isKill: dmg.killed,
          isHeadshot: hit.isHeadshot,
        });

        if (dmg.killed) {
          entry.shootable.active = false;
          syncAliveBotCounts(entriesRef.current);

          if (hit.attackerId === 'player') {
            liveFrameState.lastBannerText = hit.isHeadshot
              ? `ELIMINADO: ${entry.agent.name} (HEADSHOT!)`
              : `ELIMINADO: ${entry.agent.name}`;
            liveFrameState.lastBannerTimer = 2.0;
          }
        }
      };
    }

    entriesByIdRef.current = mapById;
    botShootablesRef.current = shootables;

    // Pre-allocate PerceivedEntity slots (1 player + N bots) for zero-GC useFrame
    const cands: PerceivedEntity[] = [
      {
        id: 'player',
        team: playerTeam,
        position: { x: 0, y: 0, z: 0 },
        headPosition: { x: 0, y: 1.65, z: 0 },
        alive: true,
      },
    ];
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i].agent;
      cands.push({
        id: a.id,
        team: a.team,
        position: { x: a.position.x, y: a.position.y, z: a.position.z },
        headPosition: { x: a.position.x, y: a.position.y + 1.56, z: a.position.z },
        alive: a.vitals.alive,
      });
    }
    candidatesRef.current = cands;
    schedulerRef.current.reset(entries.length);

    const unsubs = entries.map((e) => targetRegistry.register(e.shootable));
    matchRuntime.botManagerActive = true;
    syncAliveBotCounts(entries);

    const unsubNoise = gameEvents.on('noise', (noise) => {
      const list = entriesRef.current;
      for (let i = 0; i < list.length; i++) {
        notifyBotOfNoise(list[i].agent, noise);
      }
    });

    return () => {
      unsubNoise();
      unsubs.forEach((u) => u());
      matchRuntime.botManagerActive = false;
      matchRuntime.aliveBotsT = 0;
      matchRuntime.aliveBotsCT = 0;
    };
  }, [entries, playerTeam]);

  // Clean round reset whenever respawnSignal changes (also runs on initial mount)
  useEffect(() => {
    const list = entriesRef.current;
    const strategy = pickRoundStrategy(resetSignal);
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      assignBotRoundStrategy(entry.agent, strategy, resetSignal);
      resetBotAgent(entry.agent, entry.spawnPos, entry.spawnYaw);
      entry.shootable.active = true;
      syncBotVisualAndHitboxes(entry.agent, entry.boneRefs, entry.shootable);
    }
    schedulerRef.current.reset(list.length);
    syncAliveBotCounts(list);
  }, [resetSignal, entries]);

  useFrame((_, delta) => {
    if (useUiStore.getState().paused) return;

    const dt = Math.min(0.1, Math.max(0.001, delta));
    const list = entriesRef.current;
    const cands = candidatesRef.current;
    if (list.length === 0 || cands.length === 0) return;

    const currentPlayerTeam = liveFrameState.playerTeam;
    const matchPhase = liveFrameState.matchPhase;
    const bombState = liveFrameState.bombState;
    const bombPos = liveFrameState.bombPosition;

    // 1. Refresh pre-allocated candidate table in-place (zero allocations)
    const playerCand = cands[0];
    playerCand.team = currentPlayerTeam;
    playerCand.position.x = liveFrameState.playerWorldPos.x;
    playerCand.position.y = liveFrameState.playerWorldPos.y;
    playerCand.position.z = liveFrameState.playerWorldPos.z;
    playerCand.headPosition.x = liveFrameState.playerHeadWorldPos.x;
    playerCand.headPosition.y = liveFrameState.playerHeadWorldPos.y;
    playerCand.headPosition.z = liveFrameState.playerHeadWorldPos.z;
    playerCand.alive = liveFrameState.playerAlive;

    let anyCtDefusing = false;
    for (let i = 0; i < list.length; i++) {
      const a = list[i].agent;
      const c = cands[i + 1];
      c.team = a.team;
      c.position.x = a.position.x;
      c.position.y = a.position.y;
      c.position.z = a.position.z;
      c.headPosition.x = a.position.x;
      c.headPosition.y = a.position.y + (a.isCrouching ? 1.24 : 1.56);
      c.headPosition.z = a.position.z;
      c.alive = a.vitals.alive && a.state !== 'Dead';

      if (a.team === 'CT' && a.state === 'DefuseBomb' && a.vitals.alive) {
        anyCtDefusing = true;
      }
    }

    // 2. Begin staggered vision time-slicing frame (max 1 bot raycasting per frame)
    const scheduler = schedulerRef.current;
    scheduler.beginFrame(dt);

    // 3. Step every bot FSM + resolve shots, footsteps, bomb actions, and bone hitboxes
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const bot = entry.agent;
      const shouldCheckVision =
        bot.vitals.alive && bot.state !== 'Dead' && scheduler.shouldCheckVision(i);

      const anotherCtDefusing =
        anyCtDefusing && !(bot.team === 'CT' && bot.state === 'DefuseBomb');

      _fsmContext.matchPhase = matchPhase;
      _fsmContext.bombState = bombState;
      _fsmContext.bombPosition = bombPos;
      _fsmContext.shouldRunVisionCheck = shouldCheckVision;
      _fsmContext.candidates = cands;
      _fsmContext.anotherCtDefusing = anotherCtDefusing;

      stepBotFSM(bot, _fsmContext, dt, _stepOut);

      if (bot.team === 'CT' && bot.state === 'DefuseBomb' && bot.vitals.alive) {
        anyCtDefusing = true;
      }

      // Footstep noise emission for Stage 5 spatial audio & opposing bot hearing
      if (_stepOut.emittedFootstep) {
        gameEvents.emit('noise', {
          position: { x: bot.position.x, y: bot.position.y, z: bot.position.z },
          radius: 13,
          sourceId: bot.id,
          team: bot.team,
          kind: 'footstep',
          timestamp: performance.now(),
        });
      }

      // Bot shot execution (wall-occluded raycast against world, enemy bots & player)
      if (_stepOut.firedShot) {
        const weaponDef = getWeaponDefinition(bot.weaponId);
        _shotOriginCopy.x = _stepOut.shotOrigin.x;
        _shotOriginCopy.y = _stepOut.shotOrigin.y;
        _shotOriginCopy.z = _stepOut.shotOrigin.z;
        _shotDirCopy.x = _stepOut.shotDir.x;
        _shotDirCopy.y = _stepOut.shotDir.y;
        _shotDirCopy.z = _stepOut.shotDir.z;

        gameEvents.emit('weaponFired', {
          shooterId: bot.id,
          team: bot.team,
          weaponId: bot.weaponId,
          origin: { x: _shotOriginCopy.x, y: _shotOriginCopy.y, z: _shotOriginCopy.z },
          direction: { x: _shotDirCopy.x, y: _shotDirCopy.y, z: _shotDirCopy.z },
          ammoRemaining: bot.ammoInMag,
          magSize: BOT_MAG_SIZE,
          isPlayer: false,
        });

        gameEvents.emit('noise', {
          position: { x: _shotOriginCopy.x, y: _shotOriginCopy.y, z: _shotOriginCopy.z },
          radius: weaponDef.noiseRadiusM,
          sourceId: bot.id,
          team: bot.team,
          kind: 'gunshot',
          timestamp: performance.now(),
        });

        // 3a. Clamp max shot distance against Dust 2 walls & cover boxes
        const worldHit = raycastWorldBoxes(
          _shotOriginCopy,
          _shotDirCopy,
          weaponDef.rangeM,
          raycastBlocks
        );
        const maxDist = worldHit ? worldHit.distance : weaponDef.rangeM;

        // 3b. Check enemy bots
        const botHit = raycastTargets(
          _shotOriginCopy,
          _shotDirCopy,
          maxDist,
          botShootablesRef.current,
          bot.team
        );

        // 3c. Check player hitboxes if enemy team & alive
        const playerHit =
          liveFrameState.playerAlive && bot.team !== currentPlayerTeam
            ? raycastPlayerHitboxes(_shotOriginCopy, _shotDirCopy, maxDist)
            : null;

        const hitPlayerCloser =
          playerHit !== null && (botHit === null || playerHit.distance <= botHit.distance);

        if (hitPlayerCloser && playerHit) {
          const baseDmg = computeZoneDamage(bot.weaponId, playerHit.zone);
          // Cap bot headshot burst slightly for fair VR combat without grenades
          const fairDamage =
            playerHit.zone === 'head' ? Math.round(baseDmg * 0.6) : baseDmg;
          matchRuntime.damagePlayer(
            bot.id,
            bot.team,
            bot.weaponId,
            fairDamage,
            playerHit.zone,
            { x: _shotOriginCopy.x, y: _shotOriginCopy.y, z: _shotOriginCopy.z }
          );
        } else if (botHit) {
          const victimEntry = entriesByIdRef.current.get(botHit.target.id);
          if (victimEntry) {
            const rawDamage = computeZoneDamage(bot.weaponId, botHit.zone);
            const dmg = applyBotDamage(
              victimEntry.agent,
              bot.team,
              rawDamage,
              botHit.zone,
              _shotOriginCopy,
              false
            );
            if (dmg.applied) {
              gameEvents.emit('damage', {
                attackerId: bot.id,
                attackerTeam: bot.team,
                victimId: victimEntry.agent.id,
                victimTeam: victimEntry.agent.team,
                weaponId: bot.weaponId,
                zone: botHit.zone,
                damage: dmg.hpDamage,
                origin: { x: _shotOriginCopy.x, y: _shotOriginCopy.y, z: _shotOriginCopy.z },
                isKill: dmg.killed,
                isHeadshot: botHit.zone === 'head',
              });
              if (dmg.killed) {
                victimEntry.shootable.active = false;
              }
            }
          }
        }
      }

      // Bot C4 plant / defuse callbacks into matchRuntime
      if (_stepOut.plantedBomb) {
        matchRuntime.botArmBomb({
          x: _stepOut.plantPosition.x,
          y: _stepOut.plantPosition.y,
          z: _stepOut.plantPosition.z,
        });
      }
      if (_stepOut.defusedBomb) {
        matchRuntime.botDefuseBomb();
      }

      // 4. Sync articulated bones, animations & bone-coupled hitboxes in-place
      syncBotVisualAndHitboxes(bot, entry.boneRefs, entry.shootable);
    }

    // 5. Update alive bot counts for MatchStateMachine win conditions
    syncAliveBotCounts(list);
  });

  return (
    <group name="bot-manager-root">
      {entries.map((entry) => (
        <BotVisual
          key={entry.agent.id}
          id={entry.agent.id}
          team={entry.agent.team}
          boneRefs={entry.boneRefs}
          assets={sharedAssets}
        />
      ))}
    </group>
  );
}
