OUTLINE_VERSION = 1


def rectangle_contour(width, height):
    w, h = float(width), float(height)
    return [
        {'type': 'line', 'to': [w, 0.0]},
        {'type': 'line', 'to': [w, h]},
        {'type': 'line', 'to': [0.0, h]},
        {'type': 'line', 'to': [0.0, 0.0]},
    ]


def rectangle_outline(width, height):
    return {'version': OUTLINE_VERSION, 'contour': rectangle_contour(width, height), 'holes': []}


def rectangle_source(width, height):
    return {'version': OUTLINE_VERSION, 'contour': rectangle_contour(width, height), 'holes': [], 'corner_treatments': []}
