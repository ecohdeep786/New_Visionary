import assert from 'node:assert/strict';
import test from 'node:test';
import { videoEmbedInfo } from '../src/lib/formFormat.js';
import { parseMediaEmbed } from '../src/lib/slideFormat.js';

for (const [editor, parse] of [['Forms', videoEmbedInfo], ['Slides', parseMediaEmbed]]) {
  test(editor + ' keeps a specific clip in a playlist but rejects playlist and channel placeholders', () => {
    for (const url of ['https://youtu.be/videoseries', 'https://youtube.com/watch?v=live_stream',
      'https://youtube.com/shorts/videoseries']) {
      assert.equal(parse(url), null, url);
    }
    for (const host of ['youtube.com', 'www.youtube-nocookie.com']) {
      for (const suffix of ['videoseries?list=PLexample', 'live_stream/?channel=UCexample']) {
        assert.equal(parse('https://' + host + '/embed/' + suffix), null, host + '/' + suffix);
      }
    }
    for (const route of ['embed/aaaaaaaaaaa?list=PLexample', 'watch?v=aaaaaaaaaaa&list=PLexample']) {
      const item = parse('https://www.youtube.com/' + route);
      assert.ok((item?.embedUrl ?? item?.src)?.endsWith('/aaaaaaaaaaa'));
    }
  });

  test(editor + ' identifies the Vimeo clip rather than the collection', () => {
    for (const path of ['showcase/12345678/video', 'album/12345678/video', 'groups/12345678/videos', 'channels/12345678']) {
      const item = parse('https://vimeo.com/' + path + '/987654321/?ref=lesson');
      assert.equal(item?.provider, 'vimeo', path);
      assert.equal(item.embedUrl ?? item.src, 'https://player.vimeo.com/video/987654321');
    }
  });

  test(editor + ' refuses a collection alone, a malformed clip or a second ID posing as a clip', () => {
    for (const url of [
      'https://vimeo.com/showcase/12345678',
      'https://vimeo.com/showcase/12345678/video/9876543210123',
      'https://player.vimeo.com/video/1234567890123/7654321',
      'https://vimeo.com/12345/67890',
      'https://youtu.be/aaaaaaaaaaa/bbbbbbbbbbb',
      'https://youtube.com/embed/aaaaaaaaaaa/bbbbbbbbbbb',
    ]) assert.equal(parse(url), null, url);
  });

  test(editor + ' accepts a single YouTube target and never switches clips using a second query value', () => {
    const id = 'aaaaaaaaaaa';
    for (const path of ['youtu.be/' + id, 'youtube.com/shorts/' + id, 'youtube.com/embed/' + id]) {
      const media = parse('https://' + path + '?v=' + id + '&t=12');
      assert.ok((media?.embedUrl ?? media?.src)?.endsWith('/' + id));
      assert.equal(parse('https://' + path + '?v=bbbbbbbbbbb'), null);
    }
    assert.equal(parse('https://www.youtube.com/watch?v=aaaaaaaaaaa&v=bbbbbbbbbbb'), null);
    assert.equal(parse('https://www.youtube.com/channel/aaaaaaaaaaa?v=bbbbbbbbbbb'), null);
  });
}
