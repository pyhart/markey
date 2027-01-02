# Videos and credits

## Videos from your own words

Open **Publish**, **Videos**, **Create** and choose what to start from:

| Choice | What you give |
|---|---|
| **From words** | A text that says what the video shows |
| **From a picture** | A picture that starts to move. You can add the last picture too |
| **From several pictures** | Up to eight pictures, such as a person and a product |
| **Copy a movement** | A picture of a person, and a video with the movement |
| **New style** | Your video and a ready style |
| **Change a video** | Your video and what should be different |
| **Make it longer** | Your video and what happens next |

Choose the quality, the length, the size and the sound. The price shows before you start. Some qualities can make several shots in one video.

## Size and number of videos

These choices work for templates and for videos from your own words:

| Choice | What you can set |
|---|---|
| **Screen** | Phone, TV, square post, tall post, Pinterest, tablet, old TV, cinema, or **My own size** with any width and height from 128 to 4096 points |
| **Sharpness** | 480p, 720p, 1080p, 1440p or 4K |
| **How many** | One to four videos at once. Each one is different and is paid for |
| **More choices** | The same video for up to five more screens at no extra price, cut edges or a background, pictures a second, and speed |

- Some AI qualities can work at 1080p. That costs more credits, and the price shows it. If a quality cannot work as sharp as you want, the page says so and the video is enlarged.
- **Another size** on a finished video makes it again for another screen. It is free, because your own server does it.
- 4K takes your server several times longer than 720p.

This page needs a video service. The developer connects it once for everyone, under **Developer**, **Videos**. It is optional: without it, drawn videos work as before.

## Drawn videos

Cartoon, whiteboard, quiz, news, photo tour, sale and more. Your own server makes them with [FFmpeg](https://ffmpeg.org/download.html). They cost you only computer time. The Docker image already has FFmpeg.

Choose a template under **Publish**, **Videos**, say what it is about, and the platform writes the scenes, adds voice and captions, and can plan the post.

## AI films

3D cartoon, real people, product films and more. An AI service makes them and charges for each film. There are two ways:

| Way | Who pays the AI service |
|---|---|
| The workspace connects its own fal.ai, Google Gemini or ComfyUI under **Videos**, **Video AI** | The workspace. It needs no credits for the film |
| The workspace uses credits | You, the owner. Your customers pay you for the credits |

## Sell credits

1. Open **Developer**, **Payments**. Enter your Stripe secret key. Customers pay with Stripe. Try it with a test key first.
2. On the same page, set the credit packs, the monthly plans and the free credits.
3. Open **Developer**, **Videos**. Enter the key of one service or both:

| Service | What it makes | Key |
|---|---|---|
| Higgsfield | Videos from words, pictures and other videos, and better AI films | Key ID, a colon, then the secret, from [its console](https://console.higgsfield.ai) |
| fal.ai | AI films from templates, and the quality Basic | [API key](https://fal.ai/dashboard/keys) |

Both services charge you for each video, so keep money in your account there. Your customers see neither their names nor the names of their models.

## Your profit

The platform sets the price of every AI video by itself, so that **70%** of it stays with you. You can change this number under **Developer**, **Videos**.

- It counts with your cheapest credits, so a large pack or plan does not eat the profit.
- It takes off a payment fee of 5% and 30 cents. Your real fee can be lower or higher.
- It reads the real costs every 6 hours. If a video would cost more than expected, the price changes before anything is bought.
- Some costs cannot be read before the first video. The table then shows a guess with the word **About**. Compare it with your bill and set your own price if needed.
- Server costs, taxes, refunds and free credits are not counted.

You can also write your own price for a quality or a template. The table shows the profit of each one in red when it is below your number. Your own price always counts, even at a loss.

One credit is worth about one US cent. Each new person gets 100 free credits once. Credits are held when a video starts, taken when it is ready, and given back when it fails.

The credit packs must be in US dollars for the profit to be right, because the services charge in US dollars. With another currency, set the profit higher or lower to match.

Read the terms of each service before you sell. They allow apps with their own value, not plain reselling.

## Voices and captions

| What | Free on your own server | Paid |
|---|---|---|
| Voice | Windows voices on a Windows server, or [Piper](https://github.com/OHF-Voice/piper1-gpl) with `PIPER` and `PIPER_VOICE` | OpenAI, fal.ai and others, with your own key |
| Captions from speech | [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with `WHISPER_MODEL` | OpenAI and others, with your own key |

Voices, music and AI services have their own terms. Check that you may use them in videos that you sell.
