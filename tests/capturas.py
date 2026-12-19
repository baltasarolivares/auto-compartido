"""Capturas de la app en un celular simulado, con datos de muestra (sin tocar la base real)."""
import json, re, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parent.parent
PUBLICO = RAIZ / 'public'
SALIDA = RAIZ / 'tests' / 'capturas'
SALIDA.mkdir(exist_ok=True)
muestra = json.loads((RAIZ / 'tests' / 'muestra.json').read_text())
mensual = json.loads((RAIZ / 'tests' / 'muestra-mensual.json').read_text())
M = {m['nombre']: m['id'] for m in muestra['miembros']}

FUENTES = """
@font-face { font-family: 'Overpass'; font-weight: 400; src: url('/fonts/overpass-latin-400-normal.woff2') format('woff2'); }
@font-face { font-family: 'Overpass'; font-weight: 600; src: url('/fonts/overpass-latin-600-normal.woff2') format('woff2'); }
@font-face { font-family: 'Overpass'; font-weight: 700; src: url('/fonts/overpass-latin-800-normal.woff2') format('woff2'); }
@font-face { font-family: 'Overpass'; font-weight: 800; src: url('/fonts/overpass-latin-800-normal.woff2') format('woff2'); }
@font-face { font-family: 'Overpass Mono'; font-weight: 600; src: url('/fonts/overpass-mono-latin-600-normal.woff2') format('woff2'); }
"""

servidor = subprocess.Popen([sys.executable, '-m', 'http.server', '8123', '--bind', '127.0.0.1'], cwd=PUBLICO,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
errores = []
try:
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True)
        ctx = nav.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, locale='es-CL',
                              timezone_id='America/Santiago', is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errores.append(str(e)))
        page.on('console', lambda m: errores.append(m.text) if m.type == 'error' else None)

        def supabase(route):
            url, metodo = route.request.url, route.request.method
            if 'v_corte_mensual' in url:
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(mensual['cortes']))
            if 'v_historial_mensual' in url:
                filas = mensual['historial']
                m = re.search(r'mes=eq\.([0-9-]+)', url)
                if m: filas = [f for f in filas if f['mes'] == m.group(1)]
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(filas))
            if url.endswith('/rpc/app_estado'):
                return route.fulfill(status=200, content_type='application/json', body=json.dumps(muestra))
            if url.endswith('/rpc/cerrar_y_comenzar'):
                return route.fulfill(status=200, content_type='application/json',
                                     body=json.dumps({'deja_id': 'd1', 'toma_id': 't1', 'cerrado_de': M['Balta']}))
            if metodo == 'POST' and '/rest/v1/' in url:
                return route.fulfill(status=201, content_type='application/json', body=json.dumps([{'id': 'nuevo-1'}]))
            return route.fulfill(status=200, content_type='application/json', body='[]')

        page.route('https://fpougkrqnadnxkrpimli.supabase.co/**', supabase)
        page.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(status=200, content_type='text/css', body=FUENTES))
        page.route('https://fonts.gstatic.com/**', lambda r: r.abort())

        def foto(nombre, completa=False):
            page.wait_for_timeout(250)
            page.screenshot(path=str(SALIDA / f'{nombre}.png'), full_page=completa)

        page.goto('http://127.0.0.1:8123/')
        page.wait_for_selector('.persona')
        foto('01-inicio')
        foto('02-inicio-historial-maxus', completa=True)
        page.click('button[role=tab]:has-text("Cuentas")')
        foto('03-cuentas', completa=True)

        # Cande entra y elige la Maxus, donde Balta sigue en una manejada
        page.click('button[role=tab]:has-text("Maxus")')
        page.click('.persona:has-text("Cande")')
        foto('04-autos')
        page.click('.auto:has-text("Maxus")')
        foto('05-otra-persona-manejando')
        page.click('text=No, soy Cande')
        page.keyboard.type('52530')
        foto('06-cerrar-y-comenzar')
        page.click('#guardar')
        page.wait_for_selector('.sello')
        foto('07-listo-relevo')

        # Magi en el Subaru: no calza
        page.click('text=Listo')
        page.wait_for_selector('.persona')
        page.click('.persona:has-text("Magi")')
        page.click('.auto:has-text("Subaru")')
        foto('08-auto-libre')
        page.click('text=Iniciar manejada')
        page.keyboard.type('31120')
        foto('09-iniciar-no-calza')
        page.fill('#km', '')
        page.keyboard.type('31080')
        foto('10-iniciar-calza')

        # Carga de bencina
        page.go_back()
        page.click('text=Cargar bencina')
        page.keyboard.type('31080')
        page.click('#monto')
        page.keyboard.type('45000')
        page.click('.opcion:has-text("No")')
        foto('11-carga', completa=True)

        # Ajustes
        page.goto('http://127.0.0.1:8123/')
        page.wait_for_selector('.rueda')
        page.click('.rueda')
        page.wait_for_selector('.meses')
        foto('12-ajustes', completa=True)
        with page.expect_download() as descarga:
            page.click('.meses li:has-text("Noviembre") button')
        archivo = descarga.value
        destino = SALIDA / archivo.suggested_filename
        archivo.save_as(str(destino))
        print('Descarga:', archivo.suggested_filename, destino.stat().st_size, 'bytes')
        nav.close()
finally:
    servidor.terminate()

print('Errores en la página:', errores or 'ninguno')
print('Capturas:', sorted(x.name for x in SALIDA.glob('*.png')))
