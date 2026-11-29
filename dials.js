/* dials.js --- panel de diales para Spinning Galaxies
 *
 * Basado en el dial "GSAP Draggable with Range Slider" (gsap-draggable.zip), adaptado como
 * componente reutilizable. Se usa para:
 *   - Dial de tiempo (centro): arco de 270°, continuo, de 0 a la duración.
 *   - Dial de inclinación X (izquierda) e Y (derecha): giro libre de 360° con escala discreta.
 * Necesita gsap, Draggable (y opcionalmente InertiaPlugin) cargados antes.
 */
(function( global ) {
    'use strict';

    var NS = 'http://www.w3.org/2000/svg';
    var DEG = Math.PI / 180;

    /* ---------- utilidades ---------- */

    function svgEl( tag, attrs, parent ) {
        var n = document.createElementNS( NS, tag );
        for( var k in attrs ) {
            if( attrs.hasOwnProperty( k ) ) { n.setAttribute( k, attrs[k] ); }
        }
        if( parent ) { parent.appendChild( n ); }
        return n;
    }

    function h( tag, cls, text ) {
        var n = document.createElement( tag );
        if( cls ) { n.className = cls; }
        if( text !== undefined ) { n.textContent = text; }
        return n;
    }

    /* Punto sobre el círculo: a en grados, 0 = las 12, sentido horario. Centro (100,100). */
    function pol( r, a ) {
        return [ 100 + r * Math.sin( a * DEG ), 100 - r * Math.cos( a * DEG ) ];
    }

    function arcPath( r, a0, a1 ) {
        var p0 = pol( r, a0 ), p1 = pol( r, a1 );
        return 'M' + p0[0].toFixed( 2 ) + ' ' + p0[1].toFixed( 2 ) +
            ' A' + r + ' ' + r + ' 0 ' + ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' +
            p1[0].toFixed( 2 ) + ' ' + p1[1].toFixed( 2 );
    }

    function wrap180( d ) {
        d = ((d + 180) % 360 + 360) % 360 - 180;
        return d === -180 ? 180 : d;
    }

    function gcd( a, b ) {
        while( b ) { var t = a % b; a = b; b = t; }
        return a;
    }

    /* Ángulo en grados -> "π/4", "5π/12", etc. (decimal si la fracción no es "limpia"). */
    function piFraction( deg ) {
        var d = Math.round( deg );
        if( d === 0 ) { return '0'; }
        var n = Math.abs( d ), den = 180, g = gcd( n, den );
        n /= g; den /= g;
        if( den > 36 ) { return (deg * DEG).toFixed( 2 ); }
        return (d < 0 ? '\u2212' : '') + (n === 1 ? '' : n) + '\u03c0' + (den === 1 ? '' : '/' + den);
    }

    /* ---------- componente Dial ---------- */

    /* opts: container, label, sweep (270 = arco con rango; 0 = giro libre 360°),
     *       min, max (sólo sweep), getStep() (grados; escala discreta, sólo giro libre),
     *       inertia, bigText, onStart, onChange(valor), onEnd
     * Valor: sweep -> min..max ; giro libre -> grados (-180, 180] */
    function createDial( opts ) {
        var sweep = opts.sweep || 0;
        var min = opts.min || 0, max = opts.max || 1;
        var value = 0, lastRot = null;

        var root = svgEl( 'svg', { 'class': 'gx-dial', viewBox: '0 0 200 200',
            role: 'slider', 'aria-label': opts.label || 'dial' }, null );
        opts.container.appendChild( root );

        svgEl( 'circle', { cx: 100, cy: 100, r: 97, 'class': 'gx-outer' }, root );

        var track, buffer, prog;
        if( sweep ) {
            track  = svgEl( 'path', { d: arcPath( 86, -135, 135 ), 'class': 'gx-track' }, root );
            buffer = svgEl( 'path', { d: arcPath( 93, -135, 135 ), 'class': 'gx-buffer',
                pathLength: 1, 'stroke-dasharray': '0 1' }, root );
            prog   = svgEl( 'path', { d: arcPath( 86, -135, 135 ), 'class': 'gx-prog',
                pathLength: 1, 'stroke-dasharray': '0 1' }, root );
        }

        var ticksG = svgEl( 'g', { 'class': 'gx-ticks' }, root );
        svgEl( 'circle', { cx: 100, cy: 100, r: 66, 'class': 'gx-well' }, root );

        var knob = svgEl( 'g', { 'class': 'gx-knob' }, root );
        svgEl( 'circle', { cx: 100, cy: 100, r: 62, 'class': 'gx-face' }, knob );
        svgEl( 'line', { x1: 100, y1: 100, x2: 100, y2: 56, 'class': 'gx-pointer' }, knob );
        svgEl( 'circle', { cx: 100, cy: 50, r: 5.5, 'class': 'gx-marker' }, knob );

        var tVal  = svgEl( 'text', { x: 100, y: opts.bigText ? 106 : 104, 'class': 'gx-val' + (opts.bigText ? ' big' : '') }, root );
        var tSub  = svgEl( 'text', { x: 100, y: opts.bigText ? 124 : 121, 'class': 'gx-sub' }, root );
        var tNote = svgEl( 'text', { x: 100, y: 138, 'class': 'gx-note' }, root );

        function buildTicks() {
            while( ticksG.firstChild ) { ticksG.removeChild( ticksG.firstChild ); }
            var i, a, p0, p1;
            if( sweep ) {
                for( i = 0; i <= 20; i++ ) {
                    var major = (i % 5 === 0);
                    a = -135 + i * 13.5;
                    p0 = pol( 70, a ); p1 = pol( major ? 80 : 76, a );
                    svgEl( 'line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1],
                        'class': 'gx-tick' + (major ? ' major' : '') }, ticksG );
                }
            } else {
                var step = (opts.getStep && opts.getStep()) || 15;
                var n = Math.round( 360 / step );
                for( i = 0; i < n; i++ ) {
                    a = i * step;
                    var mj = (a % 90 === 0);
                    p0 = pol( 70, a ); p1 = pol( mj ? 88 : 78, a );
                    svgEl( 'line', { x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1],
                        'class': 'gx-tick' + (mj ? ' major' : '') }, ticksG );
                }
            }
        }
        buildTicks();

        function valToRot( v ) {
            return sweep ? (v - min) / (max - min) * 270 - 135 : v;
        }
        function rotToVal( rot ) {
            return sweep ? min + (rot + 135) / 270 * (max - min) : wrap180( rot );
        }
        function showProgress( v ) {
            if( sweep ) {
                var f = Math.min( Math.max( (v - min) / (max - min), 0 ), 1 );
                prog.setAttribute( 'stroke-dasharray', f.toFixed( 4 ) + ' 1' );
            }
        }

        gsap.set( knob, { transformOrigin: '50% 50%', rotation: valToRot( 0 ) } );

        var useInertia = !!opts.inertia && !!global.InertiaPlugin;
        var cfg = {
            type: 'rotation',
            inertia: useInertia,
            onPress: function() { if( opts.onStart ) { opts.onStart(); } },
            onRelease: function() { if( opts.onEnd ) { opts.onEnd(); } },
            onDrag: emit,
            onThrowUpdate: emit
        };
        if( sweep ) {
            cfg.bounds = { minRotation: -135, maxRotation: 135 };
        }
        if( opts.getStep ) {
            var snapFn = function( v ) {
                var s = opts.getStep();
                return s ? Math.round( v / s ) * s : v;
            };
            cfg.liveSnap = snapFn;
            cfg.snap = snapFn;
        }
        var inst = Draggable.create( knob, cfg )[0];

        function emit() {
            value = rotToVal( this.rotation );
            lastRot = this.rotation;
            showProgress( value );
            if( opts.onChange ) { opts.onChange( value ); }
        }

        function busy() {
            return inst.isPressed || inst.isDragging || inst.isThrowing;
        }

        return {
            busy: busy,
            getValue: function() { return value; },

            /* Gira la perilla desde afuera (no hace nada mientras el usuario la mueve). */
            setValue: function( v ) {
                if( busy() ) { return; }
                value = v;
                var rot = valToRot( v );
                if( lastRot === null || Math.abs( rot - lastRot ) > 1e-4 ) {
                    gsap.set( knob, { rotation: rot } );
                    inst.update();
                    lastRot = rot;
                }
                showProgress( v );
            },

            /* Cambia el rango del dial de arco (p. ej. al modificar la duración). */
            setRange: function( newMax ) {
                max = newMax;
                lastRot = null;
            },

            /* Parte del arco ya calculada (0..1). */
            setBuffer: function( f ) {
                if( buffer ) { buffer.setAttribute( 'stroke-dasharray', Math.min( Math.max( f, 0 ), 1 ).toFixed( 4 ) + ' 1' ); }
            },

            setText: function( main, sub, note ) {
                if( main !== undefined && tVal.textContent !== main ) { tVal.textContent = main; }
                if( sub  !== undefined && tSub.textContent !== sub )  { tSub.textContent = sub; }
                if( note !== undefined && tNote.textContent !== note ) { tNote.textContent = note; }
            },

            buildTicks: buildTicks,
            root: root
        };
    }

    /* ---------- panel de control ---------- */

    var ICONS = {
        back:  '<svg viewBox="0 0 24 24"><path d="M11 6 3 12l8 6zM21 6l-8 6 8 6z"/></svg>',
        fwd:   '<svg viewBox="0 0 24 24"><path d="M13 6l8 6-8 6zM3 6l8 6-8 6z"/></svg>',
        play:  '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>'
    };

    var STEPS = [ 5, 15, 30, 45 ]; /* grados de la escala discreta */

    function segmented( labelText, items, onSelect ) {
        var wrap = h( 'div', 'gx-group' );
        if( labelText ) { wrap.appendChild( h( 'span', 'gx-group-label', labelText ) ); }
        var btns = items.map( function( it, idx ) {
            var b = h( 'button', 'gx-btn', it.label );
            b.type = 'button';
            b.addEventListener( 'click', function() { onSelect( it.value ); } );
            wrap.appendChild( b );
            return b;
        } );
        wrap.update = function( selectedValue, labels ) {
            btns.forEach( function( b, idx ) {
                b.setAttribute( 'aria-pressed', items[idx].value === selectedValue ? 'true' : 'false' );
                if( labels ) { b.textContent = labels[idx]; }
            } );
        };
        return wrap;
    }

    function init( api, parent ) {
        gsap.registerPlugin( Draggable );
        if( global.InertiaPlugin ) { gsap.registerPlugin( global.InertiaPlugin ); }

        var cfg = { unit: 'deg', step: 15 };

        var panel = h( 'div', 'gx-controls' );
        parent.appendChild( panel );

        /* --- barra superior: unidad, paso, auto-giro, nueva simulación, ocultar --- */
        var bar = h( 'div', 'gx-toolbar' );
        var items = h( 'div', 'gx-toolbar-items' );

        var unitGroup = segmented( 'Unidad', [
            { label: '\u00b0', value: 'deg' }, { label: 'rad', value: 'rad' } ],
            function( u ) { cfg.unit = u; refreshToolbar(); } );
        var stepGroup = segmented( 'Paso', STEPS.map( function( s ) { return { label: s + '\u00b0', value: s }; } ),
            function( s ) { cfg.step = s; refreshToolbar(); dialX.buildTicks(); dialY.buildTicks(); } );

        unitGroup.title = 'Unidad de los \u00e1ngulos';
        stepGroup.title = 'Paso de la escala discreta de inclinaci\u00f3n';
        var spinBtn = h( 'button', 'gx-btn', 'Auto-giro' );
        spinBtn.type = 'button';
        spinBtn.addEventListener( 'click', function() { api.setSpin( !api.getStatus().spin ); } );

        var newBtn = h( 'button', 'gx-btn', '\u21bb Nueva' );
        newBtn.type = 'button';
        newBtn.title = 'Generar una simulación nueva';
        newBtn.addEventListener( 'click', function() { api.restart(); } );

        var zGroup = h( 'div', 'gx-group' );
        zGroup.appendChild( h( 'span', 'gx-group-label', 'Giro Z' ) );
        var zText = h( 'span', 'gx-ztext', '0' );
        zGroup.appendChild( zText );
        var zStop = h( 'button', 'gx-btn', '\u25a0' );
        zStop.type = 'button';
        zStop.title = 'Detener la rotaci\u00f3n en Z';
        zStop.setAttribute( 'aria-label', 'Detener la rotaci\u00f3n en Z' );
        zStop.addEventListener( 'click', function() { api.setSpinZ( 0 ); } );
        zGroup.appendChild( zStop );

        var hideBtn = h( 'button', 'gx-btn gx-hide', '\u25be' );
        hideBtn.type = 'button';
        hideBtn.title = 'Ocultar / mostrar controles';
        hideBtn.setAttribute( 'aria-label', 'Ocultar o mostrar controles' );
        hideBtn.addEventListener( 'click', function() {
            var c = panel.classList.toggle( 'collapsed' );
            hideBtn.textContent = c ? '\u25b4' : '\u25be';
        } );

        /* Duración editable. */
        var durRow = h( 'label', 'gx-duration' );
        durRow.appendChild( h( 'span', null, 'Duraci\u00f3n' ) );
        var durInput = document.createElement( 'input' );
        durInput.type = 'number'; durInput.min = 1; durInput.step = 1; durInput.inputMode = 'decimal';
        durRow.appendChild( durInput );
        durRow.appendChild( h( 'span', null, 's' ) );
        durInput.addEventListener( 'change', function() {
            var v = parseFloat( durInput.value );
            if( isNaN( v ) ) { v = api.getStatus().duration; }
            durInput.value = api.setDuration( v );
        } );

        items.appendChild( durRow );
        items.appendChild( unitGroup );
        items.appendChild( stepGroup );
        items.appendChild( spinBtn );
        items.appendChild( zGroup );
        items.appendChild( newBtn );
        bar.appendChild( items );
        bar.appendChild( hideBtn );
        panel.appendChild( bar );

        /* --- fila de diales --- */
        var row = h( 'div', 'gx-row' );
        var left = h( 'div', 'gx-col gx-side' );
        var center = h( 'div', 'gx-col gx-center' );
        var right = h( 'div', 'gx-col gx-side' );
        row.appendChild( left ); row.appendChild( center ); row.appendChild( right );
        panel.appendChild( row );

        /* Inclinación X (izquierda) e Y (derecha): giro libre con escala discreta. */
        var dialX = createDial( {
            container: left, label: 'Inclinaci\u00f3n en X', sweep: 0, inertia: true,
            getStep: function() { return cfg.step; },
            onChange: function( deg ) { api.setView( deg * DEG, null ); showAngle( dialX, deg ); }
        } );
        left.appendChild( h( 'div', 'gx-cap', 'Inclinaci\u00f3n X' ) );

        var dialY = createDial( {
            container: right, label: 'Inclinaci\u00f3n en Y', sweep: 0, inertia: true,
            getStep: function() { return cfg.step; },
            onStart: function() { api.setSpin( false ); }, /* al tomar el dial se detiene el auto-giro */
            onChange: function( deg ) { api.setView( null, deg * DEG ); showAngle( dialY, deg ); }
        } );
        right.appendChild( h( 'div', 'gx-cap', 'Inclinaci\u00f3n Y' ) );

        /* Dial de tiempo (centro). */
        var resume = { dir: 0, speed: 1 };
        var dialT = createDial( {
            container: center, label: 'Tiempo', sweep: 270, min: 0, max: 10, bigText: true,
            onStart: function() { /* al tocar el dial se pausa; al soltarlo se retoma lo que había */
                var s = api.getStatus();
                resume.dir = s.dir; resume.speed = s.speed;
                api.setPlayback( 0, 1 );
            },
            onChange: function( t ) { api.seek( t ); },
            onEnd: function() {
                var s = api.getStatus();
                if( (resume.dir > 0 && s.t < s.duration - 1e-6) || (resume.dir < 0 && s.t > 1e-6) ) {
                    api.setPlayback( resume.dir, resume.speed );
                }
                resume.dir = 0;
            }
        } );

        /* Botones back / play-pause / forward. */
        var transport = h( 'div', 'gx-transport' );
        function tbtn( cls, icon, label ) {
            var b = h( 'button', 'gx-tbtn ' + cls );
            b.type = 'button';
            b.title = label;
            b.setAttribute( 'aria-label', label );
            b.innerHTML = icon + '<span class="gx-badge"></span>';
            transport.appendChild( b );
            return b;
        }
        var bBack = tbtn( 'back', ICONS.back, 'Retroceder (toques repetidos: \u00d72, \u00d74, \u00d78)' );
        var bPlay = tbtn( 'play', ICONS.play, 'Reproducir / pausar' );
        var bFwd  = tbtn( 'fwd', ICONS.fwd, 'Avanzar (toques repetidos: \u00d72, \u00d74, \u00d78)' );
        center.appendChild( transport );

        function press( kind ) {
            var s = api.getStatus();
            if( kind === 'play' ) {
                api.setPlayback( s.dir !== 0 ? 0 : 1, 1 );
            } else {
                var d = (kind === 'fwd') ? 1 : -1;
                if( s.dir === d ) {
                    api.setPlayback( d, s.speed >= 8 ? 1 : s.speed * 2 ); /* 1 -> 2 -> 4 -> 8 -> 1 */
                } else {
                    api.setPlayback( d, 1 );
                }
            }
        }
        bBack.addEventListener( 'click', function() { press( 'back' ); } );
        bPlay.addEventListener( 'click', function() { press( 'play' ); } );
        bFwd.addEventListener( 'click', function() { press( 'fwd' ); } );

        /* --- textos y sincronización --- */
        function showAngle( dial, deg ) {
            var w = wrap180( deg );
            if( cfg.unit === 'deg' ) {
                dial.setText( Math.round( w ) + '\u00b0', (w * DEG).toFixed( 2 ) + ' rad' );
            } else {
                dial.setText( piFraction( w ), Math.round( w ) + '\u00b0' );
            }
        }

        function showSpinZ( v ) {
            var sgn = v > 0 ? '+' : (v < 0 ? '\u2212' : '');
            var a = Math.abs( v );
            zText.textContent = sgn + (cfg.unit === 'deg' ? Math.round( a / DEG ) + '\u00b0/s' : a.toFixed( 2 ) + ' rad/s');
        }

        function refreshToolbar() {
            unitGroup.update( cfg.unit );
            stepGroup.update( cfg.step, STEPS.map( function( s ) {
                return cfg.unit === 'deg' ? s + '\u00b0' : piFraction( s );
            } ) );
            var st = api.getStatus();
            showAngle( dialX, st.rotX / DEG );
            showAngle( dialY, st.rotY / DEG );
            showSpinZ( st.spinZ );
        }
        refreshToolbar();

        var lastDur = -1, lastMaxDur = -1, lastBuf = -1, lastRX = NaN, lastRY = NaN, lastPlaying = null, lastSZ = NaN, lastUnit = '';

        api.onFrame = function( s ) {
            /* tiempo */
            if( s.duration !== lastDur ) {
                lastDur = s.duration;
                dialT.setRange( s.duration );
                if( document.activeElement !== durInput ) { durInput.value = s.duration; }
            }
            if( s.maxDuration !== lastMaxDur ) {
                lastMaxDur = s.maxDuration;
                durInput.max = s.maxDuration;
                durInput.title = 'Entre 1 y ' + s.maxDuration + ' s';
            }
            dialT.setValue( s.t );
            var buf = s.buffered / s.duration;
            if( Math.abs( buf - lastBuf ) > 0.002 || buf >= 1 ) { lastBuf = buf; dialT.setBuffer( buf ); }

            var note = s.waiting ? 'calculando\u2026'
                : s.dir === 0 ? 'pausa'
                : (s.dir < 0 ? '\u25c0' : '\u25b6') + (s.speed > 1 ? ' \u00d7' + s.speed : '');
            dialT.setText( s.t.toFixed( 2 ), '/ ' + s.duration.toFixed( 1 ) + ' s', note );

            /* botones */
            var playing = s.dir !== 0;
            if( playing !== lastPlaying ) {
                lastPlaying = playing;
                bPlay.innerHTML = (playing ? ICONS.pause : ICONS.play) + '<span class="gx-badge"></span>';
                bPlay.classList.toggle( 'active', playing );
            }
            bBack.classList.toggle( 'active', s.dir < 0 );
            bFwd.classList.toggle( 'active', s.dir > 0 );
            bBack.lastChild.textContent = (s.dir < 0 && s.speed > 1) ? '\u00d7' + s.speed : '';
            bFwd.lastChild.textContent  = (s.dir > 0 && s.speed > 1) ? '\u00d7' + s.speed : '';
            spinBtn.setAttribute( 'aria-pressed', s.spin ? 'true' : 'false' );
            if( s.spinZ !== lastSZ || cfg.unit !== lastUnit ) { lastSZ = s.spinZ; lastUnit = cfg.unit; showSpinZ( s.spinZ ); }

            /* inclinación: sigue al auto-giro y al arrastre con el mouse/touch sobre el canvas */
            if( s.rotX !== lastRX ) {
                lastRX = s.rotX;
                dialX.setValue( wrap180( s.rotX / DEG ) );
                if( !dialX.busy() ) { showAngle( dialX, s.rotX / DEG ); }
            }
            if( s.rotY !== lastRY ) {
                lastRY = s.rotY;
                dialY.setValue( wrap180( s.rotY / DEG ) );
                if( !dialY.busy() ) { showAngle( dialY, s.rotY / DEG ); }
            }
        };
    }

    global.GalaxyDial = { create: createDial };
    global.GalaxyControls = { init: init };

})( window );
