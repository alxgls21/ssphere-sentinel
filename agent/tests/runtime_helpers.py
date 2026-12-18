"""Shared stand-ins for runner and CLI tests."""

import signal


def capture_signal(installed):
    def fake_signal(sig, handler):
        installed[sig] = handler
        return signal.SIG_DFL

    return fake_signal


def record_posts(posts, post_fn):
    def recording(url, *, headers=None, payload=None, timeout=10.0):
        posts.append(payload)
        return post_fn(url, headers=headers, payload=payload, timeout=timeout)

    return recording
