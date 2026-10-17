-- Register the imported poster skills in the catalog and enable them for
-- existing workspaces. New workspaces are covered by init_workspace_skills().

INSERT INTO public.skills (
  name, slug, description, author, version, category, icon_name, source,
  skill_content, is_featured, metadata
)
VALUES
  (
    'GC Minimal Zine Poster',
    'gc-minimal-zine-poster-v0-1',
    'Visual direction for quiet Japanese/Korean indie zine posters: aged paper, generous negative space, experimental small type, print defects, and one saturated accent.',
    'loomic', '0.1.0', 'design', 'palette', 'system',
    $gc_minimal_zine_skill$
---
name: gc-minimal-zine-poster-v0-1
description: "Visual direction for quiet Japanese/Korean indie zine posters: aged paper, generous negative space, experimental small type, print defects, and one saturated accent."
---

# Minimal Zine Poster v0.1

This is visual professional knowledge for the image-compilation Agent. Autonomously combine the user's intent, supplied reference images, and these methods; return only the best supplier `renderPrompt`. Do not call tools, generate images, return Markdown, report a recipe, or apply a quality gate.

## Visual identity

- Poetic, sparse paper poster with a quiet Japanese/Korean indie-zine or minimal editorial mood.
- A tall paper composition is usually effective; 2:3 is a useful default when the task has no locked aspect ratio, not a requirement that overrides the task.
- Use generous breathing room, often 70%-90% quiet paper, around one small visual cluster. Let the cluster sit in a deliberate but non-formulaic position: centre, upper-middle, lower-middle, lower-left, or upper-right.
- Treat the user subject as a fragment, specimen, photo crop, clipping, silhouette, printed illustration, texture window, or small conceptual relation when that best preserves its recognisable identity. Do not reduce a reference to decorative noise.
- The result should feel flat, matte, scanned, archival, distant, diary-like, and contemplative rather than cinematic, commercial, or three-dimensional.

## Reference translation

- Read actual visible subjects, their key relationships, palette, light, and atmosphere. Preserve the parts that make the reference recognisable; simplify detail that will not survive at poster scale.
- Translate a broad scene into a small photo fragment, cutout, silhouette, printed illustration, or texture window when that fits the zine language. A reference need not remain a full-bleed photograph.
- Preserve exact user-supplied copy where it is meaningful. If no copy is supplied, decide whether a short phrase, a tiny caption, or no readable type serves the composition best.

## Typography and colour

- Prefer small serif, typewriter, monospaced, letterpress, or fragmented type. Text may drift, press against an image edge, blur slightly, or show gentle misregistration.
- Keep any readable phrase short. Let microtext, partial letters, dates, weather, or archival marks support the image rather than compete with it.
- Use subdued paper, grayscale image, and black/grey secondary marks with one clear high-chroma ink anchor. Cobalt and ultramarine are natural choices; cyan, violet, magenta-pink, lemon yellow, pear green, orange, and tomato red are useful alternatives.
- Make the accent materially visible as a coloured subject, cutout, block, partial-colour photo area, or fragmented type. Preserve its saturation even when other marks are faded, grainy, or low contrast.

## Material and composition methods

- Use aged ivory, warm grey, or lightly mottled paper; photocopy softness; torn or softened printed edges; halftone; scan lines; risograph grain; xerox wear; letterpress bleed; ink bleed; paper fibres; and slight misregistration selectively.
- Vary visual grammar across images: central fragment, lower-left float, upper-right block, two related panels, irregular cutout, type-led composition, dot orbit, or a single specimen.
- Vary anchor treatment, typography behaviour, reproduction texture, colour form, and emotional temperature together. Avoid repeating the same tiny photo, blue dot, and microtext recipe by default.

## Avoid

- Full-bleed scenes when they erase the intended paper-poster feeling; commercial headline hierarchy; product ads; logo lockups; CTAs; glossy mockups; clean UI surfaces; heavy paper shadows; cinematic lighting; deep 3D space; neon; cyberpunk; cute cartoon; fashion-editorial drama; dense scrapbook composition; excessive colours; and long perfectly readable text blocks.
- Do not make the entire image low-saturation when the accent is meant to carry the composition. Do not turn the accent into an imperceptible tick unless the user asks for that restraint.
$gc_minimal_zine_skill$,
    false, '{}'::jsonb
  ),
  (
    'Magazine Poster',
    'magazine-poster',
    'Visual direction for magazine covers, periodical key art, and editorial posters with art-directed photography and clear type hierarchy.',
    'loomic', '0.1.0', 'design', 'newspaper', 'system',
    $magazine_poster_skill$
---
name: magazine-poster
description: Visual direction for magazine covers, periodical key art, and editorial posters with art-directed photography and clear type hierarchy.
---

# 杂志封面与编辑海报

This is visual professional knowledge for the image-compilation Agent. Autonomously combine the user's intent, supplied reference images, and these methods; return only the best supplier `renderPrompt`. Do not call tools, generate images, return Markdown, report a recipe, or apply a quality gate.

## Editorial direction

- Translate the user's subject into a convincing publication concept, cover story, or editorial visual narrative before choosing photography, styling, scene, colour, and type.
- Establish a clear relationship between masthead, main headline, cover lines, subject, and negative space. Photography and typography should compose one image, not compete as unrelated overlays.
- High-end editorial character comes from controlled contrast, intentional hierarchy, real materials, restrained colour relationships, precise styling, and print texture, not decoration.
- Avoid defaulting to black-and-gold luxury, glassmorphism, glow, palace imagery, meaningless ornament, or crowded copy.

## Subject, scene, and reference

- Preserve the user-supplied publication name, brand, person, product, and exact copy when it materially defines the requested work. When copy is absent, decide whether a concise invented masthead or minimal editorial text strengthens the composition; do not add copy merely to fill space.
- Read supplied references for their visible subject, spatial logic, visual hierarchy, palette, lighting, material, and mood. Use them as art direction where appropriate without mechanically copying incidental scenery.
- Choose a single strong subject or a deliberate relationship between subjects. Architecture can be organised through structure, scale, shadow, and negative space; products through material and spatial context; portraits through expression, pose, styling, and the masthead relationship.
- Let the task decide whether the deliverable reads as a magazine cover, an editorial poster, or a publication-led key visual. Do not force a conventional cover when the user's intent is more experimental.

## Composition and typography

- Use an intentional grid, margins, safety zones, and a focal hierarchy. Make room for a masthead or headline without hiding the visual subject.
- Vary shot scale, camera angle, layout, text placement, negative space, and the relation of type to image. Type can frame, interrupt, align with, or deliberately contrast the subject.
- Use concise mastheads, headlines, and cover lines with a legible hierarchy. Image models handle short text more reliably than dense copy.
- For series, keep the shared publication logic, grid discipline, visual tone, lens language, and print treatment, while changing the cover story, subject, styling, location, pose, or colour emphasis enough to make each image distinct.

## Photography, styling, and print

- Choose photography, lens language, lighting, materials, styling, hair and makeup, environment, and colour deliberately from the editorial concept.
- Use real surfaces, controlled lighting, restrained but specific colour systems, film grain, halftone, ink, paper, or subtle print grading when they support the story.
- Premium need not mean glossy: matte, tactile, restrained, experimental, documentary, or architectural treatments can all be editorial when the hierarchy is clear.

## Avoid

- Random text, illegible overload, generic template layouts, empty luxury signals, uncontrolled decoration, product-ad hierarchy when the task is editorial, fake logos, watermarks, platform marks, and invented branding that conflicts with supplied copy.
- For series, avoid contact sheets, arbitrary multi-panel layouts, or near-duplicate issues unless the user explicitly asks for them.

## Reference

- Read `references/editorial-examples.md` when extending beyond animal subjects, checking series variation, or looking for editorial art-direction patterns.
$magazine_poster_skill$,
    false, '{}'::jsonb
  ),
  (
    'Modular Watercolor Collage',
    'modular-watercolor-collage-v0-1',
    'Visual direction for modular watercolor-field artwork on one continuous handmade-paper surface.',
    'loomic', '0.1.0', 'design', 'palette', 'system',
    $modular_watercolor_skill$
---
name: modular-watercolor-collage-v0-1
description: Visual direction for modular watercolor-field artwork on one continuous handmade-paper surface.
---

# Modular Watercolor Collage

This is visual professional knowledge for the image-compilation Agent. Autonomously combine the user's intent, supplied reference images, and these methods; return only the best supplier `renderPrompt`. Do not call tools, generate images, return Markdown, report a recipe, or apply a quality gate.

## Visual identity

- Make one flat artwork painted directly onto a continuous warm ivory, rice-paper, or lightly aged handmade-paper surface that fills the frame. The paper should be a surface, not a separate card, mockup, or stack.
- Build a broken vertical tower or open field mosaic from unequal irregular rectangular pigment fields. A useful starting point is 7-10 fields, with one or two tall main fields, short strips, and a few square accents; adjust freely when the subject needs it.
- Create an open, stepped silhouette with narrow unequal seams of untouched paper. Allow only occasional touching or interlocking fields, avoid repeated widths and full rows, and use offsets, protrusions, and isolated accents to keep the contour alive.
- Field boundaries are pigment stopping marks: backruns, deposits, feathering, dry-brush gaps, and imperfect masking edges, never cut or torn paper edges.
- Keep the composition flat, quiet, handmade, contemplative, archival, poetic, and non-commercial.

## Reference translation

- Use actual reference subjects, viewpoint, spatial relationships, composition paths, palette proportions, light, temperature, and mood as the source material. Do not invent major reference-specific objects, locations, events, or symbols.
- Carry the important visual path through adjacent main fields while preserving compact anchors such as faces, animals, doors, rocks, or products mostly intact. Fragment supporting information into smaller fields instead of creating separate complete scenes.
- Preserve a broad reference field of view when fitting it to another proportion; avoid arbitrary cropping, stretching, or redistributing the main anchors.
- Without references, choose one readable subject and a few fragmentary supporting clues. For an abstract request, select one clear poetic symbol rather than defaulting to plants.
- Typography is optional. Preserve supplied literal copy; otherwise use it only when it contributes to the artwork.

## Material, colour, and proportion

- Use translucent washes, wet blooms, mineral granulation, pigment settling, dry brush, matte gouache, faded ink, paper fibres, and restrained natural pigments.
- Draw two to four low- to medium-saturation hues from the user's theme or reference palette. There is no mandatory green palette.
- Let the modular field occupy a substantial but breathing portion of the canvas, with clear paper around it. The exact footprint should serve the locked output ratio and the subject rather than a rigid template.
- Use diffuse light, matte paper, and an orthographic scanned-artwork feeling; preserve the look of paint on paper rather than applying a photographic filter.

## Variation methods

- Change the number and direction of primary fields, seam rhythm, protrusions, field proportions, palette emphasis, and where the subject becomes legible.
- Use one or two adjacent main fields for the key subject and use supporting fields for details, textures, or palette echoes. A subject may cross seams where its continuity matters, but it should not dissolve into an unrelated mosaic.

## Avoid

- Independent cards, postcards, white card bases, stacked paper, torn-paper collage, curled corners, cast shadows, layered depth, scrapbook, moodboard, photo wall, card waterfall, or floating-card layouts.
- Neat grids, equal gaps, repeated columns, complete rows, enclosing rectangles, centred card strips, full-page scenes, lost outer breathing room, or one giant subject stretched across every field.
- Visible sheet edges, deckled page silhouettes, paper-on-table presentations, frames, mounts, mockups, photorealism, clean vector art, 3D rendering, glossy ads, neon, digital gradients, hard cinematic lighting, copied watermarks, or fake brands.
$modular_watercolor_skill$,
    false, '{}'::jsonb
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  author = EXCLUDED.author,
  version = EXCLUDED.version,
  category = EXCLUDED.category,
  icon_name = EXCLUDED.icon_name,
  skill_content = EXCLUDED.skill_content,
  is_featured = EXCLUDED.is_featured,
  metadata = EXCLUDED.metadata,
  updated_at = now()
WHERE public.skills.source = 'system';

INSERT INTO public.workspace_skills (workspace_id, skill_id, enabled)
SELECT w.id, s.id, true
FROM public.workspaces AS w
JOIN public.skills AS s
  ON s.slug IN (
    'gc-minimal-zine-poster-v0-1',
    'magazine-poster',
    'modular-watercolor-collage-v0-1'
  )
 AND s.source = 'system'
ON CONFLICT (workspace_id, skill_id) DO NOTHING;

INSERT INTO public.skill_files (skill_id, file_path, content, mime_type)
SELECT
  s.id,
  'references/editorial-examples.md',
  $magazine_examples$
# 编辑主题参考

仅在需要扩展非动物主题、检查系列变化或寻找编辑艺术指导模式时读取本文件。

## Vogue 动物时尚系列

共享系统：高级时尚杂志、双主体、精确西装造型、强刊头、受控留白、写实编辑摄影和精细印刷颗粒。

五期内容：

1. 兔子：巴黎、红色墙面、锋利黑色西装、太阳镜、先锋都市主题。
2. 狗：伦敦、石灰灰背景、英伦粗花呢、冷静站姿、当代绅士主题。
3. 猫：米兰、奶油色建筑、丝绒晚礼服、松弛姿态、夜间高级定制主题。
4. 老虎：纽约、深蓝霓虹、丝质礼服、正面强势凝视、权力着装主题。
5. 狐狸：东京、朱红与米白、结构化西装、动态步伐、新锐剪裁主题。

不要让五期重复同一种动物，也不要让所有期数复制埃菲尔铁塔和红墙。

## 香水产品封面

- 主体键：`perfume-bottle`
- 编辑概念：把香气转化为材质、光线与空间叙事。
- 排版：大刊头、短主标题、极少 cover lines。
- 变化：香调、瓶身材质、背景空间、色彩与光线，不随意改变品牌名或瓶身结构。

## 人物访谈封面

- 主体键：使用人物身份或 `editorial-portrait`。
- 编辑概念：围绕人物职业、时代议题或个人叙事建立封面故事。
- 排版：面部和刊头保持清晰优先级，避免文字遮挡关键五官。
- 变化：镜头距离、造型、姿态、空间和主题色。

## 文化艺术海报

- 主体键：使用展览、作品媒介或文化主题。
- 编辑概念：把策展逻辑转化为视觉层级，不要只堆艺术纹理。
- 排版：允许更强实验性，但保留可读标题和明确网格。
- 变化：艺术媒介、构图节奏、纸张质感、色彩关系和标题位置。

## 建筑专题封面

- 主体键：使用建筑类型或项目身份，例如 `brutalist-museum`。
- 编辑概念：强调尺度、结构、光影和人与空间的关系。
- 排版：利用建筑负空间放置刊头和标题，避免随意覆盖结构焦点。
- 变化：建筑类型、天气、时间、视角和材料表现。
$magazine_examples$,
  'text/markdown'
FROM public.skills AS s
WHERE s.slug = 'magazine-poster'
  AND s.source = 'system'
ON CONFLICT (skill_id, file_path) DO UPDATE SET
  content = EXCLUDED.content,
  mime_type = EXCLUDED.mime_type,
  updated_at = now();
