"""Register the Telegram webhook for the existing GreenSync Worker. No third-party Python modules.
Credentials entered via getpass, never saved or printed. Configure Worker secrets separately first.
"""
import argparse
import getpass
import json
import re
import urllib.parse
import urllib.request

BOT = 'GreenSync_HTK_STEM_CM_bot'

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

OPENER = urllib.request.build_opener(NoRedirect())

def worker_origin(raw):
    u = urllib.parse.urlsplit(raw.strip())
    if u.scheme != 'https' or not u.hostname or not re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:workers\.dev|netlify\.app)', u.hostname) or u.username or u.password or u.port or u.path not in ('', '/') or u.query or u.fragment:
        raise ValueError('Invalid HTTPS GreenSync origin (*.netlify.app)')
    return 'https://' + u.hostname

def telegram_call(token, method, payload):
    try:
        req = urllib.request.Request('https://api.telegram.org/bot' + token + '/' + method, data=json.dumps(payload).encode(), headers={'Content-Type': 'application/json'}, method='POST')
        with OPENER.open(req, timeout=15) as res:
            result = json.loads(res.read(100_000))
        if result.get('ok') is not True:
            raise ValueError()
        return result['result']
    except Exception:
        # Never print exceptions containing a token in the request URL.
        raise RuntimeError(f'Telegram {method} failed. Check token, connection and bot configuration.') from None

def main():
    parser = argparse.ArgumentParser(description='Set up GreenSync Telegram webhook')
    parser.add_argument('--worker', required=True, help='Actual existing GreenSync Worker HTTPS origin')
    args = parser.parse_args()
    try:
        origin = worker_origin(args.worker)
        token = getpass.getpass('Bot Token (hidden): ').strip()
        secret = getpass.getpass('TELEGRAM_WEBHOOK_SECRET, same as Cloudflare (hidden): ').strip()
        if not re.fullmatch(r'\d{5,20}:[A-Za-z0-9_-]{20,100}', token) or not re.fullmatch(r'[A-Za-z0-9_-]{32,256}', secret):
            raise ValueError('Invalid token or webhook secret format')
        bot = telegram_call(token, 'getMe', {})
        if bot.get('is_bot') is not True or bot.get('username', '').lower() != BOT.lower():
            raise ValueError('Token belongs to a different bot; no webhook changed')
        endpoint = origin + '/api/telegram/webhook'
        info = telegram_call(token, 'getWebhookInfo', {})
        if info.get('url') and info['url'] != endpoint:
            print('Bot already has another webhook. This would replace it.')
            if input('Type YES to replace it: ') != 'YES':
                print('Cancelled. No changes.'); return 1
        if telegram_call(token, 'setWebhook', {'url':endpoint,'secret_token':secret,'allowed_updates':['message'],'max_connections':5,'drop_pending_updates':False}) is not True:
            raise RuntimeError('Webhook registration not accepted')
        info = telegram_call(token, 'getWebhookInfo', {})
        if info.get('url') != endpoint:
            raise RuntimeError('Webhook URL could not be verified')
        print('Webhook registered for @' + BOT)
        print('Now link and send a test from GreenSync; registration alone does not prove message delivery.')
        if info.get('last_error_date'):
            print('Telegram reports a previous webhook error. Check Cloudflare secrets, Worker and actual link test.')
        return 0
    except (ValueError, RuntimeError) as e:
        print(str(e)); return 1
    except Exception:
        print('Setup failed. No credentials were printed.'); return 1

if __name__ == '__main__':
    raise SystemExit(main())
