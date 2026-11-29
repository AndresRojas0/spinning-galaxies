/* -*- Mode: JavaScript; tab-width: 4 -*- */
/* galaxy --- spinning galaxies */

/* Originally done by Uli Siegmund <uli@wombat.okapi.sub.org> on Amiga
 *   for EGS in Cluster
 * Port from Cluster/EGS to C/Intuition by Harald Backert
 * Port to X11 and incorporation into xlockmore by Hubert Feyrer
 *   <hubert.feyrer@rz.uni-regensburg.de>
 * Port to JavaScript by Paul Sarando
 *
 * Permission to use, copy, modify, and distribute this software and its
 * documentation for any purpose and without fee is hereby granted,
 * provided that the above copyright notice appear in all copies and that
 * both that copyright notice and this permission notice appear in
 * supporting documentation.
 *
 * This file is provided AS IS with no warranties of any kind.  The author
 * shall have no liability with respect to the infringement of copyrights,
 * trade secrets or any patents by this file or any part thereof.  In no
 * event will the author be liable for any lost revenue or profits or
 * other special, indirect and consequential damages.
 *
 * Revision History:
 * 27-Nov-26: Andres: se reemplaza el play/pause dibujado en el canvas por un panel de
 *            diales (GSAP Draggable, ver dials.js): dial de tiempo (0..duración) con
 *            back/play/forward (x1,x2,x4,x8) y dos diales de inclinación (X e Y).
 *            La simulación guarda keyframes para poder retroceder y saltar a cualquier
 *            instante de forma determinista.
 * 19-Aug-11: Paul Sarando
 *            Converted from C source to JavaScript,
 *            with some canvas and jQuery code inspired by kathack.com
 * 26-Aug-00: robert.nagtegaal@phil.uu.nl and roland@tschai.demon.nl:
 *            various improvements
 * 10-May-97: jwz@jwz.org: turned into a standalone program.
 * 18-Apr-97: Memory leak fixed by Tom Schmidt <tschmidt@micron.com>
 * 07-Apr-97: Modified by Dave Mitchell <davem@magnet.com>
 * 23-Oct-94: Modified by David Bagley <bagleyd@bigfoot.com>
 *  random star sizes
 *  colors change depending on velocity
 * 10-Oct-94: Add colors by Hubert Feyer
 * 30-Sep-94: Initial port by Hubert Feyer
 * 09-Mar-94: VMS can generate a random number 0.0 which results in a
 *            division by zero, corrected by Jouk Jansen
 *            <joukj@crys.chem.uva.nl>
 */
var DEFAULTS =
    "*delay:  20000  \n" +
    "*count:  -5     \n" +
    "*cycles:  250   \n" +
    "*ncolors:  64   \n" +
    "*fpsSolid:  true   \n";

var UNIFORM_COLORS = true;
var reshape_galaxy = 0;
var galaxy_handle_event = 0;

function NRAND( n ) {
    return Math.round( Math.random() * (n - 1) );
}

var delay = 10;      /* ms por paso de simulación a velocidad 1x  (pasos/seg = 1000 / delay) */
var batchcount = 2; /* Original -5. */
var duration = 10;   /* Andres: duración de la línea de tiempo en segundos (editable desde el panel). */
var tracks = false;
var spin = true;
var spinZ = 0;            /* Andres: velocidad de rotación en el eje Z (rad/s, + = horario) */
var MAX_SPINZ = 6;
var SPINZ_KEY_STEP = 0.25; /* incremento por cada pulsación de Left/Right */

function FLOATRAND() {
    return Math.random();
}

var MINSIZE = 1;
var MINGALAXIES = 2;
var MAX_STARS = 3000;
var MAX_IDELTAT = 50;
/* These come originally from the Cluster-version */
var DEFAULT_GALAXIES = 3;
var DEFAULT_STARS = 1000;
var DEFAULT_HITITERATIONS = 7500;
var DEFAULT_IDELTAT = 200; /* 0.02 */
var EPSILON = 0.00000001;

var sqrt_EPSILON = 0.0001;

var DELTAT = (MAX_IDELTAT * 0.0001);

var GALAXYRANGESIZE = 0.1;
var GALAXYMINSIZE = 0.15;
var QCONS = 0.00006674;
/* Andres: original 0.001, gravitational constant 6.674x10^-11 Nm^2/kg^2 = 0.00000000006674,
used 6.674x10^-11 x 10^6 */

var COLORBASE = 16;
/* colors per galaxy */
var NUMCOLORS = 1365;
var COLORSTEP = Math.round( 0xFFF / NUMCOLORS )

var MAX_DURATION = 120;      /* Andres: tope de la duración editable (segundos). */
var KEYFRAME_BUDGET = 192e6; /* Andres: memoria máxima (bytes) para los keyframes. */


/* ------------------------------------------------------------------------
 * Estado de la simulación (Andres)
 *
 * Para poder moverse libremente en el tiempo (retroceder, saltar con el dial) la
 * simulación es determinista: el estado inicial se guarda como keyframe 0 y cada
 * K pasos se guarda otro keyframe (posiciones y velocidades de galaxias y
 * estrellas). Para mostrar el paso n se restaura el keyframe floor(n/K)*K y se
 * simulan hacia adelante los pasos que faltan.
 * ------------------------------------------------------------------------ */
var sim = {
    live: null,        /* estado que se dibuja */
    builder: null,     /* estado que avanza en segundo plano generando keyframes */
    kf: [],            /* keyframes: kf[i] es el estado en el paso i*K */
    K: 20,             /* pasos entre keyframes */
    maxKf: 100,        /* máximo de keyframes que entran en el presupuesto de memoria */
    liveStep: 0,       /* paso que muestra el estado live */
    tPos: 0,           /* posición en la línea de tiempo (pasos, continuo) */
    totalSteps: 0,     /* duración en pasos */
    stepsPerSec: 100,
    dir: 0,            /* 0 pausa, 1 adelante, -1 atrás */
    speed: 1,          /* multiplicador de velocidad: 1, 2, 4, 8 */
    dirty: true,       /* hay que volver a dibujar */
    clearTracks: false
};

function newGalaxyState( n ) {
    return {
        n: n, mass: 0, col: "#FFF",
        pos: new Float64Array( 3 ), vel: new Float64Array( 3 ),
        spos: new Float64Array( 3 * n ), svel: new Float64Array( 3 * n )
    };
}

function cloneState( S ) {
    var c = { g: [] };
    for( var i = 0; i < S.g.length; i++ ) {
        var s = S.g[i], d = newGalaxyState( s.n );
        d.mass = s.mass;
        d.col = s.col;
        d.pos.set( s.pos ); d.vel.set( s.vel );
        d.spos.set( s.spos ); d.svel.set( s.svel );
        c.g.push( d );
    }
    return c;
}

function stateLength( S ) {
    var len = 0;
    for( var i = 0; i < S.g.length; i++ ) {
        len += 6 + 6 * S.g[i].n;
    }
    return len;
}

function captureState( S, buf ) {
    var o = 0;
    for( var i = 0; i < S.g.length; i++ ) {
        var g = S.g[i], m = 3 * g.n;
        buf.set( g.pos, o ); o += 3;
        buf.set( g.vel, o ); o += 3;
        buf.set( g.spos, o ); o += m;
        buf.set( g.svel, o ); o += m;
    }
}

function restoreState( S, buf ) {
    var o = 0;
    for( var i = 0; i < S.g.length; i++ ) {
        var g = S.g[i], m = 3 * g.n;
        g.pos.set( buf.subarray( o, o + 3 ) ); o += 3;
        g.vel.set( buf.subarray( o, o + 3 ) ); o += 3;
        g.spos.set( buf.subarray( o, o + m ) ); o += m;
        g.svel.set( buf.subarray( o, o + m ) ); o += m;
    }
}

function snapshot( S ) {
    var buf = new Float64Array( stateLength( S ) );
    captureState( S, buf );
    return buf;
}

/* Un paso de física. Es la misma integración que tenía draw_galaxy() (mismo orden de
 * actualización), pero separada del dibujo para poder avanzar/retroceder sin pintar. */
function physicsStep( S ) {
    var gals = S.g, ng = gals.length;
    var d, i, j, k;
    var eps = 1 / (EPSILON * sqrt_EPSILON * DELTAT * DELTAT * QCONS);
    var dt2q = DELTAT * DELTAT * QCONS;

    for( i = 0; i < ng; ++i ) {
        var gt = gals[i], n = gt.n, sp = gt.spos, sv = gt.svel;

        for( j = 0; j < n; ++j ) {
            var j3 = 3 * j;
            var px = sp[j3], py = sp[j3 + 1], pz = sp[j3 + 2];
            var v0 = sv[j3], v1 = sv[j3 + 1], v2 = sv[j3 + 2];

            for( k = 0; k < ng; ++k ) {
                var gk = gals[k], kp = gk.pos;
                var d0 = kp[0] - px;
                var d1 = kp[1] - py;
                var d2 = kp[2] - pz;

                d = d0 * d0 + d1 * d1 + d2 * d2;
                if( d > EPSILON ) {
                    d = gk.mass / (d * Math.sqrt( d )) * dt2q;
                } else {
                    d = gk.mass / (eps * Math.sqrt( eps ));
                }

                v0 += d0 * d;
                v1 += d1 * d;
                v2 += d2 * d;
            }

            sv[j3] = v0; sv[j3 + 1] = v1; sv[j3 + 2] = v2;
            sp[j3] = px + v0; sp[j3 + 1] = py + v1; sp[j3 + 2] = pz + v2;
        }

        for( k = i + 1; k < ng; ++k ) {
            var gtk = gals[k];
            var e0 = gtk.pos[0] - gt.pos[0];
            var e1 = gtk.pos[1] - gt.pos[1];
            var e2 = gtk.pos[2] - gt.pos[2];

            d = e0 * e0 + e1 * e1 + e2 * e2;
            if( d > EPSILON ) {
                d = 1 / (d * Math.sqrt( d )) * DELTAT * QCONS;
            } else {
                d = 1 / (EPSILON * sqrt_EPSILON) * DELTAT * QCONS;
            }

            e0 *= d;
            e1 *= d;
            e2 *= d;
            gt.vel[0] += e0 * gtk.mass;
            gt.vel[1] += e1 * gtk.mass;
            gt.vel[2] += e2 * gtk.mass;
            gtk.vel[0] -= e0 * gt.mass;
            gtk.vel[1] -= e1 * gt.mass;
            gtk.vel[2] -= e2 * gt.mass;
        }

        gt.pos[0] += gt.vel[0] * DELTAT;
        gt.pos[1] += gt.vel[1] * DELTAT;
        gt.pos[2] += gt.vel[2] * DELTAT;
    }
}

/* Último paso que se puede mostrar con los keyframes calculados hasta ahora. */
function frontier() {
    return Math.min( sim.totalSteps, sim.kf.length * sim.K - 1 );
}

/* Calcula keyframes en segundo plano (con un presupuesto de milisegundos por cuadro). */
function buildAhead( budgetMs ) {
    var needKf = Math.ceil( sim.totalSteps / sim.K );
    if( sim.kf.length - 1 >= needKf ) {
        return;
    }
    var t0 = performance.now(), K = sim.K;
    while( sim.kf.length - 1 < needKf && performance.now() - t0 < budgetMs ) {
        for( var s = 0; s < K; s++ ) {
            physicsStep( sim.builder );
        }
        sim.kf.push( snapshot( sim.builder ) );
    }
}

function maxDuration() {
    var steps = (sim.maxKf - 2) * sim.K;
    return Math.max( 1, Math.min( MAX_DURATION, Math.floor( steps / sim.stepsPerSec ) ) );
}

function applyDuration( sec ) {
    sec = Math.min( Math.max( sec, 1 ), maxDuration() );
    duration = sec;
    sim.totalSteps = Math.round( sec * sim.stepsPerSec );
    if( sim.tPos > sim.totalSteps ) {
        sim.tPos = sim.totalSteps;
        if( sim.dir > 0 ) {
            sim.dir = 0;
            sim.speed = 1;
        }
    }
    sim.dirty = true;
    return sec;
}

/* Lleva el estado live al paso indicado (que debe estar dentro de frontier()). */
function moveTo( step ) {
    var S = sim.live, K = sim.K;
    var forward = step >= sim.liveStep;

    if( !(forward && step - sim.liveStep <= 2 * K) ) {
        var ki = Math.floor( step / K );
        restoreState( S, sim.kf[ki] );
        sim.liveStep = ki * K;
    }
    while( sim.liveStep < step ) {
        physicsStep( S );
        sim.liveStep++;
    }
    if( !forward ) {
        sim.clearTracks = true;
    }
    sim.dirty = true;
}

function tick( dt ) {
    var gp = universe;

    if( spin ) {
        gp.rot_y += 0.02 * sim.stepsPerSec * dt; /* 0.02 rad por paso, como en el original */
        if( gp.rot_y > Math.PI ) {
            gp.rot_y -= 2 * Math.PI;
        }
        sim.dirty = true;
    }

    if( spinZ !== 0 ) {
        gp.rot_z += spinZ * dt;
        if( gp.rot_z > Math.PI ) { gp.rot_z -= 2 * Math.PI; }
        if( gp.rot_z < -Math.PI ) { gp.rot_z += 2 * Math.PI; }
        sim.dirty = true;
    }

    buildAhead( Math.round( sim.tPos ) > frontier() ? 14 : 4 );

    var front = frontier();
    if( sim.dir !== 0 ) {
        sim.tPos += sim.dir * sim.speed * sim.stepsPerSec * dt;
        if( sim.dir < 0 && sim.tPos <= 0 ) {
            sim.tPos = 0;
            sim.dir = 0; sim.speed = 1;
        } else if( sim.dir > 0 && sim.tPos >= sim.totalSteps ) {
            sim.tPos = sim.totalSteps;
            sim.dir = 0; sim.speed = 1;
        } else if( sim.dir > 0 && sim.tPos > front ) {
            sim.tPos = front; /* espera a que se calculen más keyframes */
        }
    }

    var target = Math.max( 0, Math.min( Math.round( sim.tPos ), front ) );
    if( target !== sim.liveStep ) {
        moveTo( target );
    }
}

/* ------------------------------------------------------------------------
 * API para el panel de diales (dials.js)
 * ------------------------------------------------------------------------ */
var GalaxyAPI = {
    onFrame: null,
    _st: { t: 0, duration: 0, maxDuration: 0, buffered: 0, waiting: false,
           dir: 0, speed: 1, rotX: 0, rotY: 0, spin: true, spinZ: 0 },

    getStatus: function() {
        var st = this._st, sps = sim.stepsPerSec;
        st.t = sim.tPos / sps;
        st.duration = sim.totalSteps / sps;
        st.maxDuration = maxDuration();
        st.buffered = frontier() / sps;
        st.waiting = Math.round( sim.tPos ) > frontier();
        st.dir = sim.dir;
        st.speed = sim.speed;
        st.rotX = universe.rot_x;
        st.rotY = universe.rot_y;
        st.spin = spin;
        st.spinZ = spinZ;
        return st;
    },

    /* dir: 0 pausa, 1 adelante, -1 atrás.  speed: 1, 2, 4, 8 */
    setPlayback: function( dir, speed ) {
        if( dir > 0 && sim.tPos >= sim.totalSteps ) {
            sim.tPos = 0; /* al darle play al final, reinicia */
        }
        if( dir < 0 && sim.tPos <= 0 ) {
            dir = 0;
        }
        sim.dir = dir;
        sim.speed = dir === 0 ? 1 : (speed || 1);
    },

    /* Salta a un instante (segundos), sin tocar el estado de reproducción. */
    seek: function( sec ) {
        sim.tPos = Math.min( Math.max( sec * sim.stepsPerSec, 0 ), sim.totalSteps );
    },

    setDuration: function( sec ) {
        return applyDuration( sec );
    },

    /* Orientación de la vista en radianes (null/undefined = no cambiar). */
    setView: function( rx, ry ) {
        if( rx !== null && rx !== undefined ) { universe.rot_x = rx; }
        if( ry !== null && ry !== undefined ) { universe.rot_y = ry; }
        sim.dirty = true;
    },

    setSpin: function( on ) {
        spin = !!on;
    },

    /* Velocidad de rotación en Z (rad/s). addSpinZ suma (+ horario, - antihorario). */
    setSpinZ: function( v ) {
        spinZ = Math.min( Math.max( v, -MAX_SPINZ ), MAX_SPINZ );
        if( Math.abs( spinZ ) < 1e-9 ) { spinZ = 0; }
    },
    addSpinZ: function( dv ) {
        this.setSpinZ( spinZ + dv );
    },

    /* P: pausa / reanuda (recuerda sentido y velocidad que tenía). */
    togglePause: function() {
        if( sim.dir !== 0 ) {
            this._resume = { dir: sim.dir, speed: sim.speed };
            this.setPlayback( 0, 1 );
        } else {
            var r = this._resume || { dir: 1, speed: 1 };
            this.setPlayback( r.dir, r.speed );
        }
    },

    restart: function() {
        startover();
    }
};

var canvas_el, canvas_ctx;
function Universe() {
    this.mat = new Array( new Array(3), new Array(3), new Array(3) ); /* Movement of stars(?) */
    this.scale = 0.0; /* Scale */
    this.midx = 0; /* Middle of screen, x */
    this.midy = 0; /* Middle of screen, y */
    this.midz = 0; // Andres: crea midz
    this.size = 0.0; /* */
    this.diff = []; /* array of doubles */
    this.galaxies = null; /* the Whole Universe */
    this.f_hititerations = 0; /* # iterations before restart */
    this.step = 0; /* */
    this.rot_y = 0.0; /* rotation of eye around center of universe, around y-axis*/
    this.rot_x = 0.0; /* rotation of eye around center of universe, around x-axis */
    this.rot_z = 0.0; /* rotation of eye around center of universe, around z-axis */
    this.panx = 0; /* Andres: desplazamiento del centro de la visualización (px) */
    this.pany = 0;

    this.onReady = function( parentNode ) {
        canvas_el = document.createElement( 'canvas' );
        canvas_el.width = document.documentElement.clientWidth || window.innerWidth || 1366;
        canvas_el.height = document.documentElement.clientHeight || window.innerHeight || 768;
        canvas_el.style.cssText = 'background-color: black; position: absolute; z-index: 500;';
        canvas_ctx = canvas_el.getContext( '2d' );

        parentNode.appendChild( canvas_el );

        var gp = universe; //Para manipular el movimiento (spin).

        /* Andres: entrada unificada con pointer events.
           - 1 dedo / botón izquierdo: arrastrar inclina la vista (rot_x, rot_y).
           - botón derecho: arrastrar-soltar horizontal aumenta la velocidad de rotación en Z.
           - 2 dedos / 2 botones a la vez / doble click mantenido / botón central: arrastran el centro. */
        canvas_el.style.touchAction = 'none';
        canvas_el.addEventListener('contextmenu', function(e){ e.preventDefault(); });

        var ptrs = {};                    // pointerId -> {x, y, type}
        var lastDown = { t: 0, x: 0, y: 0 };
        var dblPan = false;               // segundo click mantenido
        var zDrag = 0;                    // arrastre horizontal acumulado con el botón derecho

        function nTouch() {
            var n = 0;
            for( var k in ptrs ) { if( ptrs[k].type === 'touch' ) { n++; } }
            return n;
        }
        function bits( b ) { var n = 0; while( b ) { n += b & 1; b >>= 1; } return n; }
        function tilt( dx, dy ) {
            gp.rot_x += dy / 100;
            gp.rot_y += dx / 100;
            sim.dirty = true;
        }
        function pan( dx, dy ) {
            gp.panx = Math.max( -canvas_el.width, Math.min( canvas_el.width, gp.panx + dx ) );
            gp.pany = Math.max( -canvas_el.height, Math.min( canvas_el.height, gp.pany + dy ) );
            sim.dirty = true;
        }

        canvas_el.addEventListener('pointerdown', function(e){
            ptrs[e.pointerId] = { x: e.clientX, y: e.clientY, type: e.pointerType };
            try { canvas_el.setPointerCapture( e.pointerId ); } catch( err ) {}
            if( e.pointerType === 'mouse' ) {
                var now = Date.now();
                dblPan = e.button === 0 && (now - lastDown.t < 350) &&
                    Math.abs( e.clientX - lastDown.x ) < 8 && Math.abs( e.clientY - lastDown.y ) < 8;
                lastDown = { t: dblPan ? 0 : now, x: e.clientX, y: e.clientY };
                zDrag = 0;
            }
        });

        canvas_el.addEventListener('pointermove', function(e){
            var p = ptrs[e.pointerId];
            if( !p ) { return; }
            var dx = e.clientX - p.x, dy = e.clientY - p.y;
            p.x = e.clientX; p.y = e.clientY;

            if( e.pointerType === 'touch' ) {
                var n = nTouch();
                if( n >= 2 ) { pan( dx / n, dy / n ); } else { tilt( dx, dy ); }
            } else if( bits( e.buttons ) >= 2 || dblPan || (e.buttons & 4) ) {
                pan( dx, dy );
            } else if( e.buttons & 2 ) {
                gp.rot_z += dx / 100; /* sigue al puntero mientras se arrastra */
                zDrag += dx;
                sim.dirty = true;
            } else if( e.buttons & 1 ) {
                tilt( dx, dy );
            }
        });

        function pointerEnd( e ) {
            if( !ptrs[e.pointerId] ) { return; }
            delete ptrs[e.pointerId];
            if( e.pointerType === 'mouse' ) {
                if( e.type === 'pointerup' && e.button === 2 && Math.abs( zDrag ) > 3 ) {
                    GalaxyAPI.addSpinZ( Math.max( -3, Math.min( 3, zDrag / 150 ) ) ); /* soltar = suma velocidad */
                }
                zDrag = 0;
                dblPan = false;
            }
        }
        canvas_el.addEventListener('pointerup', pointerEnd);
        canvas_el.addEventListener('pointercancel', pointerEnd);

        /* Andres: los listeners 'pointerdown' que dibujaban/detectaban el menú play-pause
           sobre el canvas se eliminaron: ahora lo reemplaza el panel de diales (dials.js). */

        var num = 8.0, keys = [];

        function update() {

            if (keys[18] && keys[38]) { //Andres: Alt+Up mueve el centro de la visualización hacia arriba.
                pan( 0, -4 );
            }

            if (keys[18] && keys[40]) { //Andres: Alt+Down mueve el centro hacia abajo.
                pan( 0, 4 );
            }

            if (!keys[18] && keys[38]) { //Andres: Zoom in with ArrowUp key.
                if (num > 2.0){
                    num--;
                }
                else {num = 2.0}
            }

            if (!keys[18] && keys[40]) { //Andres: Zoom out with ArrowDown key.
                if (num < 40.0){
                    num++;
                }
                else {num = 40.0}
            }

            if (keys[83]) { //Andres: Stop spin with S key.
                spin = false;
            }

            if (keys[87]) { //Andres: Restart spin with W key.
                spin = true;
            }

            updateScale();
            setTimeout(update, 10);
        }

        function updateScale() { //Andres: Actualiza escala.
            var gp = universe;
            var s = (canvas_el.width + canvas_el.height) / num;
            if( s !== gp.scale ) {
                gp.scale = s;
                sim.dirty = true;
            }
        }

        function fitCanvas() { //Resize to the viewport without restarting the simulation.
            var w = document.documentElement.clientWidth || window.innerWidth;
            var h = document.documentElement.clientHeight || window.innerHeight;
            if( !w || !h ) {
                return;
            }
            canvas_el.width = w;
            canvas_el.height = h;
            gp.midx = w / 2;
            gp.midy = h / 2;
            gp.midz = h / 2;
            updateScale();
            canvas_ctx.clearRect( 0, 0, w, h );
            sim.dirty = true;
        }

        window.addEventListener( 'resize', fitCanvas );

        update();

        function isTyping( e ) { //Andres: no interpretar teclas mientras se escribe en un campo (p. ej. la duración).
            var t = e.target && e.target.tagName;
            return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT';
        }

        document.body.addEventListener('keydown', function (e) { //Andres: Listener para keydown.
            if (isTyping(e)) { return; }
            keys[e.keyCode] = true;
            if (e.altKey) { keys[18] = true; }

            if (e.keyCode === 38 || e.keyCode === 40) {
                if (e.altKey) { e.preventDefault(); }
            }
            if (e.repeat || e.ctrlKey || e.metaKey) { return; }

            if (e.keyCode === 80) { //Andres: P pausa / despausa (reemplaza a P + L).
                GalaxyAPI.togglePause();
            } else if (e.keyCode === 37 && !e.altKey) { //Andres: Left suma velocidad de giro en Z hacia la izquierda.
                GalaxyAPI.addSpinZ( -SPINZ_KEY_STEP );
            } else if (e.keyCode === 39 && !e.altKey) { //Andres: Right suma velocidad de giro en Z hacia la derecha.
                GalaxyAPI.addSpinZ( SPINZ_KEY_STEP );
            } else if (e.keyCode === 67) { //Andres: C recentra la visualización.
                gp.panx = 0; gp.pany = 0; sim.dirty = true;
            }
        });
        window.addEventListener('blur', function () { keys.length = 0; });
        document.body.addEventListener('keyup', function (e) { //Andres: Listener para keyup.
            keys[e.keyCode] = false;
            if (!e.altKey) { keys[18] = false; }
        });

        init_galaxy();

        if( window.GalaxyControls ) { //Andres: panel de diales (dials.js).
            window.GalaxyControls.init( GalaxyAPI, document.body );
        }
    }
}

var universe = new Universe();

function startover() {
    var gp = universe;
    var i, j; /* more tmp */
    var w1, w2; /* more tmp */
    var d, v, w, h; /* yet more tmp */

    gp.step = 0;
    gp.rot_z = 0; /* Andres: agregando rotacion z. */
    /* Andres: la orientación de la vista (rot_x, rot_y) se conserva al generar un universo
       nuevo, porque ahora se maneja con los diales. */

    sim.stepsPerSec = 1000 / delay;
    gp.f_hititerations = Math.max( 10, Math.round( duration * sim.stepsPerSec / 4 ) );

    var ngalaxies = batchcount;
    if( ngalaxies < -MINGALAXIES ) {
        ngalaxies = NRAND( -ngalaxies - MINGALAXIES + 1 ) + MINGALAXIES;
    } else if( ngalaxies < MINGALAXIES ) {
        ngalaxies = MINGALAXIES;
    }

    var S = { g: [] };
    var totalStars = 0;

    for( i = 0; i < ngalaxies; ++i ) {
        var sinw1, sinw2, cosw1, cosw2;

        // COLORSTEP is the color granularity (1 = 4096 colors, 15 = 7).
        // Fall back to 1 for a non-positive or non-integer value.
        var colorStep = (COLORSTEP >= 1) ? Math.floor( COLORSTEP ) : 1;

        var r = Math.round( NRAND( COLORBASE ) / colorStep ) * colorStep;
        var g = Math.round( NRAND( COLORBASE ) / colorStep ) * colorStep;
        var b = Math.round( NRAND( COLORBASE ) / colorStep ) * colorStep;
        if( r + g + b == 0 ) {
            // Galaxies should not have black stars.
            r = colorStep;
            g = colorStep;
            b = colorStep;
        }

        // Each channel is a 4-bit level: clamp to 0..15 so the color is always
        // a valid 3-digit hex shorthand (#abc -> #aabbcc). Rounding above 15
        // would emit a 2-digit component and an invalid color string.
        r = Math.min( Math.max( r, 0 ), 15 );
        g = Math.min( Math.max( g, 0 ), 15 );
        b = Math.min( Math.max( b, 0 ), 15 );

        var nstars = Math.floor( (NRAND( MAX_STARS / 2 )) + MAX_STARS / 2 );
        var gt = newGalaxyState( nstars );
        gt.col = "#" + r.toString(16) + g.toString(16) + b.toString(16);
        S.g.push( gt );
        totalStars += nstars;

        w1 = 2.0 * Math.PI * FLOATRAND();
        w2 = 2.0 * Math.PI * FLOATRAND();
        sinw1 = Math.sin( w1 );
        sinw2 = Math.sin( w2 );
        cosw1 = Math.cos( w1 );
        cosw2 = Math.cos( w2 );

        gp.mat[0][0] = cosw2;
        gp.mat[0][1] = -sinw1 * sinw2;
        gp.mat[0][2] = cosw1 * sinw2;
        gp.mat[1][0] = 0.0;
        gp.mat[1][1] = cosw1;
        gp.mat[1][2] = sinw1;
        gp.mat[2][0] = -sinw2;
        gp.mat[2][1] = -sinw1 * cosw2;
        gp.mat[2][2] = cosw1 * cosw2;

        gt.vel[0] = FLOATRAND() * 2.0 - 1.0;
        gt.vel[1] = FLOATRAND() * 2.0 - 1.0;
        gt.vel[2] = FLOATRAND() * 2.0 - 1.0;
        gt.pos[0] = -gt.vel[0] * DELTAT * gp.f_hititerations + FLOATRAND() - 0.5;
        gt.pos[1] = -gt.vel[1] * DELTAT * gp.f_hititerations + FLOATRAND() - 0.5;
        gt.pos[2] = -gt.vel[2] * DELTAT * gp.f_hititerations + FLOATRAND() - 0.5;

        gt.mass = (FLOATRAND() * 1000.0) + 1;

        gp.size = GALAXYRANGESIZE * FLOATRAND() + GALAXYMINSIZE;

        for( j = 0; j < nstars; ++j ) {
            var j3 = 3 * j;
            var sinw, cosw;

            w = 2.0 * Math.PI * FLOATRAND();
            sinw = Math.sin( w );
            cosw = Math.cos( w );
            d = FLOATRAND() * gp.size;
            h = FLOATRAND() * Math.exp( -2.0 * (d / gp.size) ) / 5.0 * gp.size;
            if( FLOATRAND() < 0.5 ) {
                h = -h;
            }

            gt.spos[j3]     = gp.mat[0][0] * d * cosw + gp.mat[1][0] * d * sinw +
                gp.mat[2][0] * h + gt.pos[0];
            gt.spos[j3 + 1] = gp.mat[0][1] * d * cosw + gp.mat[1][1] * d * sinw +
                gp.mat[2][1] * h + gt.pos[1];
            gt.spos[j3 + 2] = gp.mat[0][2] * d * cosw + gp.mat[1][2] * d * sinw +
                gp.mat[2][2] * h + gt.pos[2];

            v = Math.sqrt( gt.mass * QCONS / Math.sqrt( d * d + h * h ) );
            gt.svel[j3]     = -gp.mat[0][0] * v * sinw + gp.mat[1][0] * v * cosw +
                gt.vel[0];
            gt.svel[j3 + 1] = -gp.mat[0][1] * v * sinw + gp.mat[1][1] * v * cosw +
                gt.vel[1];
            gt.svel[j3 + 2] = -gp.mat[0][2] * v * sinw + gp.mat[1][2] * v * cosw +
                gt.vel[2];

            gt.svel[j3]     *= DELTAT;
            gt.svel[j3 + 1] *= DELTAT;
            gt.svel[j3 + 2] *= DELTAT;
        }
    }

    /* Keyframes: K más grande cuando hay más estrellas, así el costo de reconstruir
       un instante (K pasos) se mantiene parecido. */
    sim.K = Math.min( 200, Math.max( 10, Math.ceil( 200000 / Math.max( totalStars, 1 ) ) ) );
    sim.maxKf = Math.max( 4, Math.floor( KEYFRAME_BUDGET / (8 * stateLength( S )) ) );
    sim.live = S;
    sim.builder = cloneState( S );
    sim.kf = [ snapshot( S ) ];
    sim.liveStep = 0;
    sim.tPos = 0;
    sim.dir = 1; /* igual que el original: arranca simulando */
    sim.speed = 1;
    sim.clearTracks = true;
    applyDuration( duration );

    canvas_ctx.clearRect( 0, 0, canvas_el.width, canvas_el.height );
    sim.dirty = true;
}

var loopStarted = false, lastTs = null;

function frame( ts ) {
    requestAnimationFrame( frame );

    var dt = (lastTs === null) ? 0 : Math.min( (ts - lastTs) / 1000, 0.1 );
    lastTs = ts;

    tick( dt );
    if( sim.dirty ) {
        draw_galaxy();
    }
    if( GalaxyAPI.onFrame ) {
        GalaxyAPI.onFrame( GalaxyAPI.getStatus() );
    }
}

function init_galaxy() {
    var gp = universe;
    var num = 8.0;

    gp.scale = (canvas_el.width + canvas_el.height) / num; //Andres: Original 8.0
    gp.midx =  canvas_el.width  / 2;
    gp.midy =  canvas_el.height / 2;
    gp.midz =  canvas_el.height / 2; //Andres: crea gp.midz
    startover();

    if( !loopStarted ) {
        loopStarted = true;
        requestAnimationFrame( frame );
    }
}

/* Dibuja el estado actual (sim.live) con la orientación de la vista actual. */
function draw_galaxy() {
    var gp = universe, ctx = canvas_ctx;
    var cox, six, cor, sir;
    var i, j;

    if( !tracks || sim.clearTracks ) {
        ctx.clearRect( 0, 0, canvas_el.width, canvas_el.height );
        sim.clearTracks = false;
    }

    cox = Math.cos( gp.rot_y );
    six = Math.sin( gp.rot_y );
    cor = Math.cos( gp.rot_x );
    sir = Math.sin( gp.rot_x );

    var scale = gp.scale, midx = gp.midx + gp.panx, midy = gp.midy + gp.pany;
    var cz = Math.cos( gp.rot_z ), sz = Math.sin( gp.rot_z ); /* Andres: rotación en el plano de la pantalla (eje Z) */

    for( i = 0; i < sim.live.g.length; ++i ) {
        var gt = sim.live.g[i], sp = gt.spos, n = gt.n;
        ctx.fillStyle = gt.col;

        for( j = 0; j < n; ++j ) {
            var j3 = 3 * j;
            var x = sp[j3], y = sp[j3 + 1], z = sp[j3 + 2];
            var X = ((cox * x) - (six * z)) * scale;
            var Y = ((cor * y) - (sir * ((six * x) + (cox * z)))) * scale;
            ctx.fillRect( X * cz - Y * sz + midx, X * sz + Y * cz + midy, 1, 1 );
        }
    }

    gp.step = sim.liveStep;
    sim.dirty = false;
}

function buildForm( universeDiv ) {
    var div = document.createElement('div');
    div.innerHTML =
'<h1 style="text-align:center; font-size:16pt">Galactic Collisions</h1>\
<div style="text-align:center; color:gray;">\
<label title="Delay in milliseconds per simulation step at 1x (10 - 1000)">\
Animation Delay: <input id="delay" type="text" size="6" value="10" />\
</label><br />\
<label title="Timeline duration in seconds (1 - 120). It can be changed later from the dial panel.">\
Duration (s): <input id="duration" type="text" size="6" value="10" />\
</label><br />\
<label title="Max number of stars per galaxy (10 - 10000)">\
Max number of stars per galaxy: <input id="maxstars" type="text" size="6" value="3000" />\
</label><br />\
<label title="Number of colors per galaxy (1 step = 4096 colors, 15 steps = 7 colors)">\
Color step per galaxy: <input id="colorstep" type="text" size="6" value="3" />\
</label><br />\
<label title="turn on/off star tracks">\
Star tracks? <input id="tracks" type="checkbox" />\
</label><br />\
<label title="do/don\'t spin viewpoint">\
Spin view? <input id="spin" type="checkbox" checked="checked" />\
</label>\
</div>\
<div id="btnStart" style="text-align:center; font-size:16pt">Loading...</div>';

    universeDiv.appendChild( div );

    return div;
}

// Read a numeric form field, coerce it to an integer within [min, max], and
// write the accepted value back so the user sees what will actually be used.
function readClampedInt( selector, min, max, fallback ) {
    var field = jQuery( selector );
    var value = parseInt( field.val(), 10 );

    if( isNaN( value ) ) {
        value = fallback;
    }

    value = Math.min( Math.max( value, min ), max );
    field.val( value );

    return value;
}

function refresh_galaxy() {
    var universeDiv = document.createElement('div');
    var form = buildForm( universeDiv );
    document.body.appendChild( universeDiv );

    var checkInterval = setInterval( function () {
        if ( window.jQuery ) {
            clearInterval( checkInterval );

            jQuery('#btnStart').empty();
            jQuery('<button>Start!</button>').click( function () {
                delay = readClampedInt( '#delay', 10, 1000, 10 );
                duration = readClampedInt( '#duration', 1, MAX_DURATION, 10 );
                MAX_STARS = readClampedInt( '#maxstars', 10, 10000, 3000 );
                COLORSTEP = readClampedInt( '#colorstep', 1, 15, 3 );
                /* Andres: jQuery 1.5.1 no tiene .prop() y .attr('checked') lee el atributo
                   original (no el estado actual del checkbox), por eso se lee directo del DOM. */
                tracks = document.getElementById('tracks').checked;
                spin = document.getElementById('spin').checked;

                universeDiv.removeChild(form);
                universe.onReady( universeDiv );
            }).css( 'font-size', '24pt' ).appendTo( '#btnStart' );
        }
    }, 100 );
}
