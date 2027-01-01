"""Resume-safe generation and quadruped rigging for the three approved cat references.

Uses the existing project Meshy MCP for generation and the official Rigging API
for animation_type=quadruped (not exposed by the installed MCP tool schema).
Credentials are read from the existing local Meshy key file, never logged/saved.
"""
import argparse
import importlib.util
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('meshy_existing', ROOT / 'scripts/meshy-winter-pet-houses.py')
existing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(existing)
DESIGNS = {
    'tuxedo': ('tuxedo-socks-v1', '01-tuxedo-socks-v1.png'),
    'cocoa': ('cocoa-bicolor-v1', '02-cocoa-bicolor-v1.png'),
    'silver': ('silver-mochi-v1', '03-silver-mochi-v1.png'),
}
SETTINGS = dict(ai_model='meshy-t2.5', model_type='smart-topology',
                texture_model='meshy-n1', should_texture=True,
                target_polycount=20000, topology='triangle',
                image_enhancement=False, target_formats=['glb'],
                multi_view_thumbnails=True, response_format='json')


def api(method, endpoint, body=None):
    key = (Path.home() / '.config/meshy/api-key').read_text().strip()
    request = urllib.request.Request('https://api.meshy.ai/openapi/v1/' + endpoint,
        data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'},
        method=method)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'Meshy HTTP {error.code}: {error.read().decode()[:800]}') from None


def save(path, value):
    existing.save(path, value)


def load(path):
    return json.loads(path.read_text())


def submit_generation(client, folder, reference):
    if (folder / 'generation-task.json').exists():
        return
    marker = folder / 'generation-request.json'
    if marker.exists():
        raise RuntimeError('Submission outcome unknown; reconcile task history before retrying: ' + str(folder))
    settings = dict(file_path=str(reference), **SETTINGS)
    save(marker, dict(submission_started=time.time(), settings=settings))
    result = client.call('meshy_image_to_3d', settings)
    save(folder / 'generation-task.json', result)
    print(json.dumps(dict(folder=folder.name, stage='generate', **result)), flush=True)


def submit_rig(folder):
    task = load(folder / 'generation-task.json')
    status = load(folder / 'generation-status.json')
    if status.get('status') != 'SUCCEEDED':
        return
    if (folder / 'rig-task.json').exists():
        return
    marker = folder / 'rig-request.json'
    if marker.exists():
        raise RuntimeError('Rig submission outcome unknown; reconcile before retrying: ' + str(folder))
    body = dict(input_task_id=task['task_id'], animation_type='quadruped', height_meters=.65)
    save(marker, dict(endpoint='/openapi/v1/rigging', submission_started=time.time(), body=body))
    result = api('POST', 'rigging', body)
    save(folder / 'rig-task.json', result)
    print(json.dumps(dict(folder=folder.name, stage='rig', task_id=result.get('result', result.get('id')))), flush=True)


def status_generation(client, folder):
    if not (folder / 'generation-task.json').exists():
        return
    task = load(folder / 'generation-task.json')
    result = client.call('meshy_get_task_status', dict(task_id=task['task_id'],
        task_type='image-to-3d', wait=False, response_format='json'))
    save(folder / 'generation-status.json', result)
    print(json.dumps(dict(folder=folder.name, stage='generate', status=result.get('status'),
        progress=result.get('progress'), credits=result.get('consumed_credits'))), flush=True)
    if result.get('status') == 'SUCCEEDED' and not (folder / 'meshy-original.glb').exists():
        download = client.call('meshy_download_model', dict(task_id=task['task_id'],
            task_type='image-to-3d', format='glb', include_textures=False,
            save_to=str(folder / 'meshy-original.glb')))
        save(folder / 'download.json', download)


def status_rig(folder):
    if not (folder / 'rig-task.json').exists():
        return
    task = load(folder / 'rig-task.json')
    task_id = task.get('result', task.get('id'))
    result = api('GET', 'rigging/' + task_id)
    save(folder / 'rig-status.json', result)
    print(json.dumps(dict(folder=folder.name, stage='rig', status=result.get('status'),
        progress=result.get('progress'), credits=result.get('consumed_credits'), error=result.get('task_error'))), flush=True)
    if result.get('status') != 'SUCCEEDED':
        return
    output = result['result']
    basic = output.get('basic_animations') or {}
    for name, url in [('meshy-rigged.glb', output.get('rigged_character_glb_url')),
                      ('meshy-walk.glb', basic.get('walking_glb_url')),
                      ('meshy-run.glb', basic.get('running_glb_url'))]:
        path = folder / name
        if path.exists():
            continue
        if not url:
            print(json.dumps(dict(folder=folder.name, missing_output=name)), flush=True)
            continue
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read()
        if data[:4] != b'glTF':
            raise ValueError('Downloaded output is not GLB: ' + name)
        temporary = path.with_suffix('.download')
        temporary.write_bytes(data)
        temporary.replace(path)
        print(json.dumps(dict(folder=folder.name, saved=name, bytes=len(data))), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['generate', 'generation-status', 'rig', 'rig-status', 'balance'])
    parser.add_argument('--cat', choices=list(DESIGNS))
    args = parser.parse_args()
    selected = {args.cat: DESIGNS[args.cat]} if args.cat else DESIGNS
    if args.mode in ['generate', 'generation-status', 'balance']:
        with existing.Meshy() as client:
            if args.mode == 'balance':
                balance = client.call('meshy_check_balance', dict(response_format='json'))
                print(json.dumps(balance), flush=True)
                return
            for key, (directory, image) in selected.items():
                folder = ROOT / 'docs/park-cats' / directory
                folder.mkdir(parents=True, exist_ok=True)
                reference = ROOT / 'docs/park-cats/references/cute-cats-v3' / image
                if args.mode == 'generate':
                    submit_generation(client, folder, reference)
                else:
                    status_generation(client, folder)
    else:
        for key, (directory, _) in selected.items():
            folder = ROOT / 'docs/park-cats' / directory
            if args.mode == 'rig':
                submit_rig(folder)
            else:
                status_rig(folder)


if __name__ == '__main__':
    main()
