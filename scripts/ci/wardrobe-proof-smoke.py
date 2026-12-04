"""Compare successful FP32 and INT8 garment smoke logs."""
import json
import sys
from pathlib import Path

MARKER = 'garment-tagging-receipt '
PROMPT_SHA256 = 'e56d04760e970e2af9da147647064b86ea3f03547ec6ad7bb62d0eb71493993d'


def read_run(variant, log, report):
    matches = [
        json.loads(line.split(MARKER, 1)[1])
        for line in Path(log).read_text().splitlines()
        if MARKER in line
    ]
    result = json.loads(Path(report).read_text())
    if (len(matches) != 1 or result['success'] is not True
            or result['numTotalTests'] != 3 or result['numPassedTests'] != 3):
        raise ValueError(f'{variant}: expected one receipt and three passing tests')
    receipt = matches[0]
    if receipt['variant'] != variant or receipt['promptSha256'] != PROMPT_SHA256:
        raise ValueError(f'{variant}: invalid model variant or prompt digest')
    if not 18 <= receipt['categoryHits'] <= 20 or not 15 <= receipt['subtypeHits'] <= 18:
        raise ValueError(f'{variant}: accuracy gate failed')
    if len(receipt['predictions']) != 20:
        raise ValueError(f'{variant}: expected 20 garment predictions')
    if len({row['file'] for row in receipt['predictions']}) != 20:
        raise ValueError(f'{variant}: fixture IDs must be unique')
    return receipt


def compare(fp32, int8):
    if fp32['promptSha256'] != int8['promptSha256']:
        raise ValueError('Prompt order or text differs across runs')
    changes = []
    for previous, current in zip(fp32['predictions'], int8['predictions'], strict=True):
        if (previous['file'], previous['sha256']) != (current['file'], current['sha256']):
            raise ValueError('Fixture input or order differs across runs')
        if (previous['category'], previous['subtype']) != (current['category'], current['subtype']):
            changes.append({'file': current['file'], 'fp32': previous, 'int8': current})
    return {
        'promptSha256': fp32['promptSha256'],
        'fp32': {key: fp32[key] for key in ('categoryHits', 'subtypeHits')},
        'int8': {key: int8[key] for key in ('categoryHits', 'subtypeHits')},
        'changedPredictions': changes,
    }


if __name__ == '__main__':
    if len(sys.argv) != 5:
        raise SystemExit('Usage: compare-smoke.py FP32_LOG FP32_JSON INT8_LOG INT8_JSON')
    fp32_run = read_run('fp32', *sys.argv[1:3])
    int8_run = read_run('int8', *sys.argv[3:5])
    print(json.dumps(compare(fp32_run, int8_run), indent=2))
