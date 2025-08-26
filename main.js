(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const TILE = 16;

  // Camera
  const camera = { x: 0, y: 0, lerp: 0.15 };

  // Input
  const keys = new Set();
  addEventListener("keydown", e => { keys.add(e.key.toLowerCase()); if ([" ","arrowup","z"].includes(e.key.toLowerCase())) e.preventDefault();});
  addEventListener("keyup", e => keys.delete(e.key.toLowerCase()));

  // Tilemap (simple 32x18, 0=empty,1=ground,2=brick,3=question,4=flag)
  const level = {
    w: 64, h: 18,
    data: Array(64*18).fill(0),
  };
  // Build ground and some platforms
  for (let x = 0; x < level.w; x++) {
    level.data[(17)*level.w + x] = 1;
    if (x % 7 === 0 && x>5) level.data[(12)*level.w + x] = 2;
  }
  // Small staircase (even less steep)
  for (let i=0;i<4;i++) {
    level.data[(16-i)*level.w + (20+i)] = 1;
    level.data[(16-i)*level.w + (21+i)] = 1;
    level.data[(16-i)*level.w + (22+i)] = 1;
  }
  // Flag at the end
  level.data[(16)*level.w + (level.w-3)] = 4;
  level.data[(15)*level.w + (level.w-3)] = 4;
  level.data[(14)*level.w + (level.w-3)] = 4;

  function tileAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= level.w || ty >= level.h) return 1;
    return level.data[ty*level.w + tx];
  }

  // Player
  const player = {
    x: 32, y: 0, w: 16, h: 24,
    vx: 0, vy: 0,
    onGround: false,
    facing: 1,
    hasStick: true,
    hasGun: false,
    isAttacking: false,
    attackCooldown: 0,
    shootCooldown: 0,
    walkFrame: 0,
    walkTimer: 0,
  };

  // Enemies (rats)
  const enemies = [];
  function spawnRat(x, y) {
    enemies.push({ 
      x, y, w: 12, h: 10, 
      vx: -0.4, vy: 0, 
      alive: true,
      health: 1,
      type: 'rat'
    });
  }
  spawnRat(200, 0);
  spawnRat(420, 0);
  spawnRat(600, 0);
  spawnRat(650, 0);
  spawnRat(700, 0);
  spawnRat(750, 0);

  // Physics constants
  const GRAVITY = 0.45;
  const FRICTION = 0.85;
  const MOVE_SPEED = 0.8;
  const MAX_RUN = 2.2;
  const JUMP_VELOCITY = -7.2;

  // Gun pickup
  const gunPickup = {
    x: 400,
    y: 240, // Put it on the ground
    w: 12,
    h: 12,
    collected: false
  };

  // Bullets
  const bullets = [];

  function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function resolveTileCollisions(body) {
    // Horizontal
    body.x += body.vx;
    let minX = Math.floor(body.x / TILE);
    let maxX = Math.floor((body.x + body.w - 1) / TILE);
    let minY = Math.floor(body.y / TILE);
    let maxY = Math.floor((body.y + body.h - 1) / TILE);
    for (let ty=minY; ty<=maxY; ty++) {
      for (let tx=minX; tx<=maxX; tx++) {
        const t = tileAt(tx, ty);
        if (t === 1 || t === 2) {
          const tileLeft = tx*TILE, tileRight = tileLeft + TILE;
          if (body.vx > 0 && body.x + body.w > tileLeft && body.x < tileLeft) { body.x = tileLeft - body.w; body.vx = 0; }
          if (body.vx < 0 && body.x < tileRight && body.x + body.w > tileRight) { body.x = tileRight; body.vx = 0; }
        }
      }
    }

    // Vertical
    body.y += body.vy;
    minX = Math.floor(body.x / TILE);
    maxX = Math.floor((body.x + body.w - 1) / TILE);
    minY = Math.floor(body.y / TILE);
    maxY = Math.floor((body.y + body.h - 1) / TILE);
    let grounded = false;
    for (let ty=minY; ty<=maxY; ty++) {
      for (let tx=minX; tx<=maxX; tx++) {
        const t = tileAt(tx, ty);
        if (t === 1 || t === 2) {
          const tileTop = ty*TILE, tileBottom = tileTop + TILE;
          if (body.vy > 0 && body.y + body.h > tileTop && body.y < tileTop) { body.y = tileTop - body.h; body.vy = 0; grounded = true; }
          if (body.vy < 0 && body.y < tileBottom && body.y + body.h > tileBottom) { body.y = tileBottom; body.vy = 0; }
        }
      }
    }
    
    // Step-up mechanism for stairs
    if (body.vx !== 0 && !grounded) {
      const stepHeight = 6;
      const stepX = body.vx > 0 ? body.x + body.w : body.x;
      const stepY = body.y + body.h - stepHeight;
      const stepTileX = Math.floor(stepX / TILE);
      const stepTileY = Math.floor(stepY / TILE);
      
      if (tileAt(stepTileX, stepTileY) === 1 || tileAt(stepTileX, stepTileY) === 2) {
        // Check if there's space above the step
        const aboveTileY = Math.floor((stepY - stepHeight) / TILE);
        if (tileAt(stepTileX, aboveTileY) === 0) {
          body.y -= stepHeight;
        }
      }
    }
    
    body.onGround = grounded;
  }

  function reset() {
    player.x = 32; player.y = 0; player.vx = 0; player.vy = 0; player.onGround = false;
    player.isAttacking = false; player.attackCooldown = 0;
    player.hasGun = false; player.shootCooldown = 0;
    player.walkFrame = 0; player.walkTimer = 0;
    enemies.length = 0; spawnRat(200, 0); spawnRat(420, 0); spawnRat(600, 0); spawnRat(650, 0); spawnRat(700, 0); spawnRat(750, 0);
    gunPickup.collected = false;
    bullets.length = 0;
  }

  function update(dt) {
    // Input
    const left = keys.has("arrowleft") || keys.has("a");
    const right = keys.has("arrowright") || keys.has("d");
    const jump = keys.has(" ") || keys.has("z") || keys.has("arrowup");
    const attack = keys.has("x") || keys.has("f");
    const shoot = keys.has("c") || keys.has("g");
    
    if (left) player.vx = Math.max(player.vx - MOVE_SPEED, -MAX_RUN), player.facing = -1;
    if (right) player.vx = Math.min(player.vx + MOVE_SPEED, MAX_RUN), player.facing = 1;
    if (!left && !right) player.vx *= FRICTION;
    if (player.onGround && jump) { player.vy = JUMP_VELOCITY; }
    
    // Attack with stick
    if (attack && player.hasStick && player.attackCooldown <= 0) {
      player.isAttacking = true;
      player.attackCooldown = 20;
    }
    
    // Shoot with gun
    if (shoot && player.hasGun && player.shootCooldown <= 0) {
      const bulletSpeed = 8;
      const bulletX = player.facing > 0 ? player.x + player.w : player.x - 4;
      bullets.push({
        x: bulletX,
        y: player.y + 12, // Adjusted for taller character
        vx: player.facing * bulletSpeed,
        vy: 0,
        w: 4,
        h: 4
      });
      player.shootCooldown = 15;
    }
    
    // Update cooldowns
    if (player.attackCooldown > 0) player.attackCooldown--;
    if (player.attackCooldown <= 10) player.isAttacking = false;
    if (player.shootCooldown > 0) player.shootCooldown--;
    
    // Walking animation
    if (Math.abs(player.vx) > 0.1 && player.onGround) {
      player.walkTimer++;
      if (player.walkTimer > 8) {
        player.walkFrame = (player.walkFrame + 1) % 4;
        player.walkTimer = 0;
      }
    } else {
      player.walkFrame = 0;
      player.walkTimer = 0;
    }

    // Gravity
    player.vy += GRAVITY;

    // Collisions
    resolveTileCollisions(player);

    // Enemies
    for (const e of enemies) {
      e.vy += GRAVITY;
      e.x += e.vx;
      e.y += e.vy;
      // flip on walls
      const tx = Math.floor((e.x + (e.vx>0?e.w:0)) / TILE);
      const ty = Math.floor((e.y + e.h/2) / TILE);
      if (tileAt(tx, ty) === 1 || tileAt(tx, ty) === 2) e.vx *= -1;
      // ground
      resolveTileCollisions(e);
      
      // Check for stick attack
      if (player.isAttacking && e.alive) {
        const attackRange = 20;
        const attackX = player.facing > 0 ? player.x + player.w : player.x - attackRange;
        const attackW = player.facing > 0 ? attackRange : attackRange;
        
        if (aabb(attackX, player.y, attackW, player.h, e.x, e.y, e.w, e.h)) {
          e.health--;
          if (e.health <= 0) {
            e.alive = false;
            e.vy = -8; // Knockback
          }
        }
      }
      
      // Collision with player
      if (e.alive && aabb(player.x, player.y, player.w, player.h, e.x, e.y, e.w, e.h)) {
        if (player.vy > 0 && player.y + player.h - e.y < 8) { 
          e.alive = false; 
          player.vy = -6; 
        }
        else reset();
      }
    }
    // remove dead
    for (let i=enemies.length-1; i>=0; i--) if (!enemies[i].alive) enemies.splice(i,1);
    
    // Update bullets
    for (let i=bullets.length-1; i>=0; i--) {
      const bullet = bullets[i];
      bullet.x += bullet.vx;
      bullet.y += bullet.vy;
      
      // Remove bullets that go off screen
      if (bullet.x < camera.x - 50 || bullet.x > camera.x + WIDTH + 50) {
        bullets.splice(i, 1);
        continue;
      }
      
      // Check bullet collisions with enemies
      for (let j=enemies.length-1; j>=0; j--) {
        const enemy = enemies[j];
        if (enemy.alive && aabb(bullet.x, bullet.y, bullet.w, bullet.h, enemy.x, enemy.y, enemy.w, enemy.h)) {
          enemy.alive = false;
          bullets.splice(i, 1);
          break;
        }
      }
    }
    
    // Check gun pickup
    if (!gunPickup.collected && aabb(player.x, player.y, player.w, player.h, gunPickup.x, gunPickup.y, gunPickup.w, gunPickup.h)) {
      player.hasGun = true;
      gunPickup.collected = true;
    }

    // Win at flag
    const flagX = (level.w-3)*TILE;
    if (player.x + player.w > flagX) {
      won = true;
    }

    // Camera follow
    const targetCamX = Math.max(0, Math.min(player.x - WIDTH/2 + player.w/2, level.w*TILE - WIDTH));
    camera.x += (targetCamX - camera.x) * camera.lerp;
  }

  // Rendering
  function draw() {
    ctx.imageSmoothingEnabled = false;
    // sky
    ctx.fillStyle = "#89c9ff";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.save();
    ctx.translate(-Math.floor(camera.x), 0);

    // ground & tiles
    for (let y=0; y<level.h; y++) {
      for (let x=0; x<level.w; x++) {
        const t = level.data[y*level.w + x];
        if (!t) continue;
        const px = x*TILE, py = y*TILE;
        if (t === 1) { ctx.fillStyle = "#7c4f2c"; ctx.fillRect(px, py, TILE, TILE); ctx.fillStyle = "#936037"; ctx.fillRect(px, py+TILE-4, TILE, 4); }
        if (t === 2) { ctx.fillStyle = "#b5651d"; ctx.fillRect(px, py, TILE, TILE); ctx.fillStyle = "#d07a28"; ctx.fillRect(px+2, py+2, TILE-4, TILE-4); }
        if (t === 4) { ctx.fillStyle = "#2c3e50"; ctx.fillRect(px+6, py-32, 4, 32); ctx.fillStyle = "#e74c3c"; ctx.fillRect(px+10, py-28, 16, 12); }
      }
    }

    // Gun pickup
    if (!gunPickup.collected) {
      ctx.fillStyle = "#FFD700";
      ctx.fillRect(gunPickup.x, gunPickup.y, gunPickup.w, gunPickup.h);
      ctx.fillStyle = "#000";
      ctx.fillRect(gunPickup.x+2, gunPickup.y+4, 8, 2);
      ctx.fillRect(gunPickup.x+8, gunPickup.y+2, 2, 6);
    }
    
    // Bullets
    for (const bullet of bullets) {
      ctx.fillStyle = "#FFD700";
      ctx.fillRect(bullet.x, bullet.y, bullet.w, bullet.h);
    }
    
    // enemies (rats)
    for (const e of enemies) {
      // rat body
      ctx.fillStyle = "#8B4513";
      ctx.fillRect(e.x, e.y, e.w, e.h);
      // rat ears
      ctx.fillStyle = "#654321";
      ctx.fillRect(e.x+1, e.y-2, 3, 3);
      ctx.fillRect(e.x+8, e.y-2, 3, 3);
      // rat eyes
      ctx.fillStyle = "#000";
      ctx.fillRect(e.x+2, e.y+2, 2, 2);
      ctx.fillRect(e.x+8, e.y+2, 2, 2);
      // rat tail
      ctx.fillStyle = "#654321";
      ctx.fillRect(e.x-3, e.y+6, 4, 2);
    }

    // player (Ethiopian character)
    // head
    ctx.fillStyle = "#8B4513"; // Brown skin
    ctx.fillRect(player.x+4, player.y-2, 8, 8);
    
    // eyes
    ctx.fillStyle = "#000";
    ctx.fillRect(player.x+5, player.y, 2, 2);
    ctx.fillRect(player.x+9, player.y, 2, 2);
    
    // body/torso
    ctx.fillStyle = "#8B4513";
    ctx.fillRect(player.x+3, player.y+6, 10, 8);
    
    // arms
    ctx.fillStyle = "#8B4513";
    ctx.fillRect(player.x+1, player.y+8, 3, 6);
    ctx.fillRect(player.x+12, player.y+8, 3, 6);
    
    // shorts
    ctx.fillStyle = "#0066CC"; // Blue shorts
    ctx.fillRect(player.x+2, player.y+14, 12, 4);
    
    // legs with walking animation
    ctx.fillStyle = "#8B4513";
    const legOffset = player.walkFrame === 1 || player.walkFrame === 3 ? 2 : 0;
    const legHeight = player.walkFrame === 1 || player.walkFrame === 3 ? 6 : 8;
    
    // Left leg
    ctx.fillRect(player.x+4, player.y+18 + legOffset, 3, legHeight);
    // Right leg
    ctx.fillRect(player.x+9, player.y+18 - legOffset, 3, legHeight);
    
    // stick weapon
    if (player.hasStick) {
      ctx.fillStyle = "#8B4513";
      const stickX = player.facing > 0 ? player.x + player.w : player.x - 8;
      ctx.fillRect(stickX, player.y+10, 8, 2);
    }
    
    // gun weapon
    if (player.hasGun) {
      ctx.fillStyle = "#2C3E50";
      const gunX = player.facing > 0 ? player.x + player.w : player.x - 6;
      ctx.fillRect(gunX, player.y+10, 6, 2);
    }
    
    // attack animation
    if (player.isAttacking) {
      ctx.fillStyle = "#FFD700";
      const attackX = player.facing > 0 ? player.x + player.w : player.x - 20;
      ctx.fillRect(attackX, player.y+8, 20, 12);
    }

    ctx.restore();

    // UI
    if (won) {
      ctx.fillStyle = "#0008";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = "#fff";
      ctx.font = "16px system-ui";
      ctx.fillText("You reached the flag! Press R to restart.", 90, HEIGHT/2);
    }
  }

  let last=0, won=false;
  function loop(ts) {
    const dt = Math.min(33, ts - last); last = ts;
    if (!won) update(dt/16.67);
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  addEventListener("keydown", e => {
    if (e.key.toLowerCase() === "r") { won=false; reset(); }
  });

})();
