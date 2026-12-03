import ResponsiveImage from "./ResponsiveImage";

interface ActiveStatusAvatarProps {
  src?: string | null;
  name?: string | null;
  size: number;
  online?: boolean;
  className?: string;
  imageTestId?: string;
}

export default function ActiveStatusAvatar({
  src,
  name,
  size,
  online = false,
  className = "",
  imageTestId,
}: ActiveStatusAvatarProps) {
  return (
    <span
      className={`active-status-avatar ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        aspectRatio: "1 / 1",
      }}
      title={online ? `${name || "User"} is live` : undefined}
    >
      <span className={`active-status-avatar__ring${online ? " is-live" : ""}`}>
        <ResponsiveImage
          src={src ?? undefined}
          alt=""
          className="active-status-avatar__image"
          loading="lazy"
          decoding="async"
          data-testid={imageTestId}
          fallback={<span className="active-status-avatar__fallback">
            {(name || "?")[0].toUpperCase()}
          </span>}
        />
      </span>
      {online && <span className="active-status-avatar__badge">LIVE</span>}
    </span>
  );
}
