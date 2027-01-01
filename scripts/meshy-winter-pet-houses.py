"""Generate/resume the six approved winter references using the configured Meshy MCP.

python3 scripts/meshy-winter-pet-houses.py submit|status|download
No credentials are copied: the project .mcp.json launches its existing server.
Task creation is recorded immediately and never blindly retried.
"""
import json
import select
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/meshy-pet-houses-winter-models-v1'
REFERENCES = ROOT / 'output/meshy-pet-houses-winter'
DESIGNS = ['01-woodland-cabin', '02-mushroom-house', '03-pebble-house',
           '04-camper-house', '05-log-house', '06-leaf-house']
SETTINGS = dict(ai_model='meshy-7.1', model_type='standard',
                texture_model='meshy-n1', should_texture=True,
                should_remesh=True, target_polycount=40000, topology='triangle',
                save_pre_remeshed_model=True, image_enhancement=False,
                target_formats=['glb'], multi_view_thumbnails=True,
                response_format='json')


class Meshy:
    def __enter__(self):
        cfg = json.loads((ROOT / '.mcp.json').read_text())['mcpServers']['meshy']
        self.process = subprocess.Popen([cfg['command'], *cfg['args']], cwd=ROOT,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.sequence = 0
        self.request('initialize', dict(protocolVersion='2024-11-05', capabilities={},
                                        clientInfo=dict(name='winter-pet-houses', version='1')))
        self.send(dict(jsonrpc='2.0', method='notifications/initialized'))
        return self

    def send(self, payload):
        self.process.stdin.write(json.dumps(payload) + '\n')
        self.process.stdin.flush()

    def request(self, method, params):
        self.sequence += 1
        self.send(dict(jsonrpc='2.0', id=self.sequence, method=method, params=params))
        deadline = time.monotonic() + 240
        while time.monotonic() < deadline:
            if not select.select([self.process.stdout], [], [], 1)[0]:
                continue
            line = self.process.stdout.readline()
            if not line:
                raise RuntimeError('Meshy MCP closed; inspect recorded tasks before resubmitting')
            try:
                response = json.loads(line)
            except json.JSONDecodeError:
                continue
            if response.get('id') != self.sequence:
                continue
            if 'error' in response:
                raise RuntimeError(str(response['error']))
            return response['result']
        raise TimeoutError('Meshy response unknown; reconcile task list before resubmitting')

    def call(self, name, arguments):
        response = self.request('tools/call', dict(name=name, arguments=arguments))
        if response.get('isError'):
            raise RuntimeError(str(response.get('content')))
        if response.get('structuredContent'):
            return response['structuredContent']
        for block in response.get('content', []):
            if block.get('type') == 'text':
                try:
                    return json.loads(block['text'])
                except json.JSONDecodeError:
                    pass
        return response

    def __exit__(self, *_):
        self.process.terminate()


def save(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    temporary.replace(path)


def main():
    mode = sys.argv[1]
    if mode not in ['submit', 'status', 'download']:
        raise ValueError('Use submit, status, or download')
    OUT.mkdir(parents=True, exist_ok=True)
    with Meshy() as meshy:
        for name in DESIGNS:
            folder = OUT / name
            folder.mkdir(exist_ok=True)
            state_file = folder / 'task.json'
            state = json.loads(state_file.read_text()) if state_file.exists() else {}
            if mode == 'submit' and not state.get('task_id'):
                # A marker also guards against ambiguous network timeouts after submission.
                if state.get('submission_started'):
                    raise RuntimeError(name + ': reconcile previous submission before retrying')
                state = dict(reference=str(REFERENCES / (name + '-winter.png')),
                             settings=SETTINGS, submission_started=time.time())
                save(state_file, state)
                result = meshy.call('meshy_image_to_3d', dict(file_path=state['reference'], **SETTINGS))
                state.update(result)
                save(state_file, state)
            elif mode == 'status' and state.get('task_id'):
                result = meshy.call('meshy_get_task_status', dict(task_id=state['task_id'],
                                    task_type='image-to-3d', wait=False, response_format='json'))
                save(folder / 'status.json', result)
                state.update(status=result.get('status'), progress=result.get('progress'),
                             consumed_credits=result.get('consumed_credits'))
                save(state_file, state)
            elif mode == 'download' and state.get('task_id'):
                model = folder / 'meshy-original.glb'
                if not model.exists():
                    result = meshy.call('meshy_download_model', dict(task_id=state['task_id'],
                                        task_type='image-to-3d', format='glb',
                                        include_textures=False, save_to=str(model)))
                    save(folder / 'download.json', result)
                print(json.dumps(dict(name=name, downloaded=model.exists(),
                                      bytes=model.stat().st_size if model.exists() else 0)), flush=True)
                continue
            print(json.dumps(dict(name=name, task_id=state.get('task_id'),
                                  status=state.get('status'), progress=state.get('progress'))), flush=True)


if __name__ == '__main__':
    main()
